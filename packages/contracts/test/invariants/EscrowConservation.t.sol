// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {Test} from "forge-std/Test.sol";
import {EscrowGovernance} from "../../contracts/governance/EscrowGovernance.sol";
import {ProjectRegistry} from "../../contracts/registry/ProjectRegistry.sol";
import {MilestoneEscrow} from "../../contracts/escrow/MilestoneEscrow.sol";
import {DisputeResolver} from "../../contracts/disputes/DisputeResolver.sol";
import {ForceEtherSender} from "../../contracts/test-helpers/ForceEtherSender.sol";
import {IEscrowGovernance} from "../../contracts/interfaces/IEscrowGovernance.sol";
import {IProjectRegistry} from "../../contracts/interfaces/IProjectRegistry.sol";
import {IMilestoneEscrow} from "../../contracts/interfaces/IMilestoneEscrow.sol";
import {
    AgreementParams,
    MilestoneInput,
    MilestoneStatus,
    AgreementStatus,
    DisputeView
} from "../../contracts/types/MilestoneXTypes.sol";

/// @notice D3 stateful-fuzzing handler. Drives every escrow transition — fund, submit, approve, reject, auto-approve,
///         deadline reclaim, dispute (both openers), ruling (including over-allocation attempts), arbitration
///         timeout, cancellation refund, claim and claimTo — with time warps, plus attacker attempts and forced ETH.
///         Reverting calls are swallowed so the fuzzer keeps exploring. Ghost variables record what the handler
///         observed so the test contract can check properties that are not visible in a single state snapshot
///         (for example "no milestone settled twice").
contract EscrowHandler is Test {
    ProjectRegistry public registry;
    MilestoneEscrow public escrow;
    DisputeResolver public resolver;

    address public constant FUNDER = address(0xF00D);
    address public constant RECIPIENT = address(0xBEEF);
    address public constant APPROVER = address(0xA11CE);
    address public constant ARBITRATOR = address(0xA4B);
    address public constant ATTACKER = address(0xBAD);
    address public constant SINK = address(0x5151);
    uint256 public constant MAX_AGREEMENTS = 10;

    uint256[] public agreementIds;
    mapping(uint256 => uint256) public milestoneCountOf;

    // ghosts
    uint256 public totalClaimed;
    uint256 public forcedEth;
    mapping(uint256 => uint256) public claimedPerAgreement;
    mapping(uint256 => mapping(uint256 => uint256)) public settlementsObserved; // entries into a terminal state
    bool public terminalStateChanged; // a terminal milestone moved again (must never happen)
    bool public attackerSucceeded; // an unauthorized call succeeded (must never happen)
    mapping(bytes32 => uint256) public calls; // per-action success counters (coverage of the campaign)

    constructor(ProjectRegistry registry_, MilestoneEscrow escrow_, DisputeResolver resolver_) {
        registry = registry_;
        escrow = escrow_;
        resolver = resolver_;
        vm.deal(FUNDER, 10_000_000 ether);
        vm.deal(address(this), 1_000 ether);
    }

    function agreementCount() external view returns (uint256) {
        return agreementIds.length;
    }

    // ------------------------------------------------------------------------------------------------ helpers

    function _isTerminal(MilestoneStatus s) internal pure returns (bool) {
        return s == MilestoneStatus.Approved || s == MilestoneStatus.Resolved || s == MilestoneStatus.Refunded;
    }

    function _statuses(uint256 id) internal view returns (MilestoneStatus[] memory s) {
        uint256 n = milestoneCountOf[id];
        s = new MilestoneStatus[](n);
        for (uint256 m = 0; m < n; ++m) {
            s[m] = escrow.getMilestone(id, m).status;
        }
    }

    /// @dev Compares statuses before/after an action and updates the settlement ghosts.
    function _track(uint256 id, MilestoneStatus[] memory before) internal {
        for (uint256 m = 0; m < before.length; ++m) {
            MilestoneStatus nowS = escrow.getMilestone(id, m).status;
            if (_isTerminal(before[m])) {
                if (nowS != before[m]) terminalStateChanged = true;
            } else if (_isTerminal(nowS)) {
                settlementsObserved[id][m] += 1;
            }
        }
    }

    function _pick(uint256 seed) internal view returns (uint256 id, bool ok) {
        if (agreementIds.length == 0) return (0, false);
        return (agreementIds[seed % agreementIds.length], true);
    }

    function _create(uint256 n, uint96 seedAmount) internal returns (uint256 id, bytes32 termsHash, uint256 total) {
        MilestoneInput[] memory ms = new MilestoneInput[](n);
        uint64 deadline = uint64(block.timestamp + 1 days);
        for (uint256 i = 0; i < n; ++i) {
            uint256 amount = bound(uint256(keccak256(abi.encode(seedAmount, i))), 1, 100 ether);
            ms[i] = MilestoneInput({amount: amount, dueDate: deadline + uint64(10 days * (i + 1)), specHash: bytes32(i)});
            total += amount;
        }
        AgreementParams memory p = AgreementParams({
            recipient: RECIPIENT,
            approver: APPROVER,
            arbitrator: ARBITRATOR,
            activationDeadline: deadline,
            reviewWindow: 1 days,
            disputeWindow: 1 days,
            arbitrationWindow: 2 days,
            timeoutRecipientBps: 3333,
            metadataHash: bytes32("meta")
        });
        vm.prank(FUNDER);
        (id, termsHash) = registry.createAgreement(p, ms);
        milestoneCountOf[id] = n;
        agreementIds.push(id);
    }

    // ------------------------------------------------------------------------------------------------ actions

    /// fund: create an agreement with 1..3 milestones, accept and fund it (both orders).
    function createAndFund(uint96 seedAmount, uint8 nSeed, bool acceptFirst) external {
        if (agreementIds.length >= MAX_AGREEMENTS) return;
        (uint256 id, bytes32 termsHash, uint256 total) = _create(bound(nSeed, 1, 3), seedAmount);
        if (acceptFirst) {
            vm.prank(RECIPIENT);
            registry.acceptAgreement(id, termsHash);
        }
        vm.prank(FUNDER);
        escrow.fund{value: total}(id);
        if (!acceptFirst) {
            vm.prank(RECIPIENT);
            registry.acceptAgreement(id, termsHash);
        }
        calls["fund"]++;
    }

    /// cancellation path: fund, then the funder cancels / the recipient declines, then anyone triggers the refund.
    function createFundCancelRefund(uint96 seedAmount, bool byRecipient, bool refundTwice) external {
        if (agreementIds.length >= MAX_AGREEMENTS) return;
        (uint256 id,, uint256 total) = _create(1, seedAmount);
        vm.prank(FUNDER);
        escrow.fund{value: total}(id);
        vm.prank(byRecipient ? RECIPIENT : FUNDER);
        registry.cancelAgreement(id);
        escrow.refundCancelledAgreement(id);
        if (refundTwice) {
            try escrow.refundCancelledAgreement(id) {
                attackerSucceeded = true;
            } catch {}
        }
        calls["cancelRefund"]++;
    }

    function submit(uint256 seed, uint8 mid) external {
        (uint256 id, bool ok) = _pick(seed);
        if (!ok) return;
        MilestoneStatus[] memory b = _statuses(id);
        vm.prank(RECIPIENT);
        try escrow.submitMilestone(id, mid % 3, keccak256(abi.encode(seed)), "ipfs://x") {
            calls["submit"]++;
        } catch {}
        _track(id, b);
    }

    function approve(uint256 seed, uint8 mid) external {
        (uint256 id, bool ok) = _pick(seed);
        if (!ok) return;
        MilestoneStatus[] memory b = _statuses(id);
        vm.prank(APPROVER);
        try escrow.approveMilestone(id, mid % 3) {
            calls["approve"]++;
        } catch {}
        _track(id, b);
    }

    function rejectIt(uint256 seed, uint8 mid) external {
        (uint256 id, bool ok) = _pick(seed);
        if (!ok) return;
        MilestoneStatus[] memory b = _statuses(id);
        vm.prank(APPROVER);
        try escrow.rejectMilestone(id, mid % 3, bytes32("r"), "") {
            calls["reject"]++;
        } catch {}
        _track(id, b);
    }

    function autoApprove(uint256 seed, uint8 mid) external {
        (uint256 id, bool ok) = _pick(seed);
        if (!ok) return;
        MilestoneStatus[] memory b = _statuses(id);
        try escrow.approveAfterReviewTimeout(id, mid % 3) {
            calls["autoApprove"]++;
        } catch {}
        _track(id, b);
    }

    function reclaim(uint256 seed, uint8 mid) external {
        (uint256 id, bool ok) = _pick(seed);
        if (!ok) return;
        MilestoneStatus[] memory b = _statuses(id);
        vm.prank(FUNDER);
        try escrow.reclaimExpiredMilestone(id, mid % 3) {
            calls["reclaim"]++;
        } catch {}
        _track(id, b);
    }

    function dispute(uint256 seed, uint8 mid, bool byFunder) external {
        (uint256 id, bool ok) = _pick(seed);
        if (!ok) return;
        MilestoneStatus[] memory b = _statuses(id);
        vm.prank(byFunder ? FUNDER : RECIPIENT);
        try resolver.openDispute(id, mid % 3, bytes32("d"), "") {
            calls["dispute"]++;
        } catch {}
        _track(id, b);
    }

    /// ruling, sometimes above the disputed amount (must revert RecipientAmountTooHigh).
    function rule(uint256 disputeSeed, uint256 share) external {
        uint256 count = resolver.disputeCount();
        if (count == 0) return;
        uint256 did = (disputeSeed % count) + 1;
        DisputeView memory d = resolver.getDispute(did);
        MilestoneStatus[] memory b = _statuses(d.agreementId);
        uint256 award = bound(share, 0, d.amount * 2);
        vm.prank(ARBITRATOR);
        try resolver.resolveDispute(did, award, bytes32("ruling"), "") {
            if (award > d.amount) attackerSucceeded = true; // over-allocation must never succeed
            calls["rule"]++;
        } catch {}
        _track(d.agreementId, b);
    }

    function timeoutResolve(uint256 disputeSeed) external {
        uint256 count = resolver.disputeCount();
        if (count == 0) return;
        uint256 did = (disputeSeed % count) + 1;
        uint256 id = resolver.getDispute(did).agreementId;
        MilestoneStatus[] memory b = _statuses(id);
        try resolver.resolveByTimeout(did) {
            calls["timeout"]++;
        } catch {}
        _track(id, b);
    }

    function warp(uint32 dt) external {
        vm.warp(block.timestamp + bound(dt, 1, 15 days));
        calls["warp"]++;
    }

    function claim(uint256 seed, bool asFunder, bool useClaimTo) external {
        (uint256 id, bool ok) = _pick(seed);
        if (!ok) return;
        address who = asFunder ? FUNDER : RECIPIENT;
        uint256 expected = escrow.claimable(id, who);
        vm.prank(who);
        if (useClaimTo) {
            try escrow.claimTo(id, payable(SINK)) returns (uint256 amount) {
                totalClaimed += amount;
                claimedPerAgreement[id] += amount;
                if (amount != expected) attackerSucceeded = true;
                calls["claimTo"]++;
            } catch {}
        } else {
            try escrow.claim(id) returns (uint256 amount) {
                totalClaimed += amount;
                claimedPerAgreement[id] += amount;
                if (amount != expected) attackerSucceeded = true;
                calls["claim"]++;
            } catch {}
        }
    }

    /// Force-sends ETH (SELFDESTRUCT); it must only ever become surplus.
    function forceEth(uint96 amount) external {
        uint256 a = bound(amount, 1, 1 ether);
        if (address(this).balance < a) return;
        new ForceEtherSender{value: a}(payable(address(escrow)));
        forcedEth += a;
        calls["force"]++;
    }

    /// Wrong-party attempts must never succeed.
    function attackerTries(uint256 seed, uint8 mid) external {
        (uint256 id, bool ok) = _pick(seed);
        if (!ok) return;
        vm.startPrank(ATTACKER);
        try escrow.approveMilestone(id, mid % 3) {
            attackerSucceeded = true;
        } catch {}
        try escrow.settleDispute(id, mid % 3, 1, 0, false) {
            attackerSucceeded = true;
        } catch {}
        try escrow.claim(id) {
            attackerSucceeded = true;
        } catch {}
        try escrow.reclaimExpiredMilestone(id, mid % 3) {
            attackerSucceeded = true;
        } catch {}
        try escrow.sweepSurplus(payable(ATTACKER)) {
            attackerSucceeded = true;
        } catch {}
        vm.stopPrank();
    }
}

/// @notice D3 fund-conservation and single-settlement invariants (INV-01, 02, 04, 05, 06, 10, 13, 15, 17).
/// @dev Run/depth are raised above the EDR defaults (256 runs, depth 500) in hardhat.config.ts (DEC-C27).
contract EscrowConservationInvariantTest is Test {
    EscrowGovernance internal governance;
    ProjectRegistry internal registry;
    MilestoneEscrow internal escrow;
    DisputeResolver internal resolver;
    EscrowHandler internal handler;

    function setUp() public {
        governance = new EscrowGovernance(0, address(this));
        registry = new ProjectRegistry(IEscrowGovernance(address(governance)));
        escrow = new MilestoneEscrow(IEscrowGovernance(address(governance)), IProjectRegistry(address(registry)));
        resolver = new DisputeResolver(
            IEscrowGovernance(address(governance)),
            IProjectRegistry(address(registry)),
            IMilestoneEscrow(address(escrow))
        );
        registry.setEscrow(address(escrow));
        escrow.setDisputeResolver(address(resolver));
        handler = new EscrowHandler(registry, escrow, resolver);
        governance.grantRole(governance.ARBITRATOR_ROLE(), handler.ARBITRATOR());
        targetContract(address(handler));
    }

    /// Sanity check that the handler really drives every path (so the invariants are not vacuous).
    function test_HandlerDrivesState() public {
        handler.createAndFund(1, 3, true); // agreement 1: 3 milestones
        handler.createAndFund(2, 2, false); // agreement 2: 2 milestones
        handler.createFundCancelRefund(3, true, true); // agreement 3: cancelled + refunded
        assertEq(handler.agreementCount(), 3);
        handler.submit(0, 0);
        handler.approve(0, 0);
        handler.claim(0, false, false);
        handler.submit(0, 1);
        handler.dispute(0, 1, true);
        handler.rule(0, type(uint256).max); // over-allocation attempt: bounded to <= 2x and may revert
        handler.rule(0, 0);
        handler.submit(1, 0);
        handler.rejectIt(1, 0);
        handler.dispute(1, 0, false);
        handler.submit(0, 2);
        handler.warp(2 days);
        handler.autoApprove(0, 2);
        handler.timeoutResolve(1);
        handler.warp(15 days);
        handler.warp(15 days);
        handler.reclaim(1, 1);
        handler.claim(2, true, true);
        handler.forceEth(0.5 ether);
        handler.attackerTries(0, 0);
        assertGt(handler.calls("approve"), 0);
        assertGt(handler.calls("autoApprove"), 0);
        assertGt(handler.calls("reclaim"), 0);
        assertGt(handler.calls("rule"), 0);
        assertGt(handler.calls("timeout"), 0);
        assertGt(handler.calls("claimTo"), 0);
        assertEq(uint8(registry.statusOf(1)), uint8(AgreementStatus.Completed));
        _checkAll();
    }

    function _checkAll() internal view {
        invariant_Solvency();
        invariant_PerAgreementBounds();
        invariant_ClaimableBounded();
        invariant_Conservation();
        invariant_NoDoubleSettlement();
        invariant_NoUnauthorizedSuccess();
    }

    /// INV-04 / INV-15: balance >= totalLiabilities, and the difference is exactly the force-sent ETH.
    function invariant_Solvency() public view {
        assertGe(address(escrow).balance, escrow.totalLiabilities());
        assertEq(address(escrow).balance, escrow.totalLiabilities() + handler.forcedEth());
        assertEq(escrow.surplus(), handler.forcedEth());
    }

    /// INV-02: per agreement released + refunded <= funded; settledCount <= milestone count; claimed <= credited.
    function invariant_PerAgreementBounds() public view {
        uint256 n = handler.agreementCount();
        for (uint256 i = 0; i < n; ++i) {
            uint256 id = handler.agreementIds(i);
            (uint256 funded, uint256 released, uint256 refunded, uint8 settled,) = escrow.getAccount(id);
            assertLe(released + refunded, funded);
            assertLe(settled, handler.milestoneCountOf(id));
            assertLe(handler.claimedPerAgreement(id), released + refunded);
            if (registry.statusOf(id) == AgreementStatus.Completed) assertEq(released + refunded, funded);
        }
    }

    /// Σ claimable <= totalLiabilities.
    function invariant_ClaimableBounded() public view {
        uint256 n = handler.agreementCount();
        uint256 sumClaimable;
        for (uint256 i = 0; i < n; ++i) {
            uint256 id = handler.agreementIds(i);
            sumClaimable += escrow.claimable(id, handler.FUNDER()) + escrow.claimable(id, handler.RECIPIENT());
            assertEq(escrow.claimable(id, handler.ATTACKER()), 0);
        }
        assertLe(sumClaimable, escrow.totalLiabilities());
    }

    /// INV-01 / INV-04: Σ locked + Σ claimable == liabilities; Σ funded == liabilities + Σ claimed.
    function invariant_Conservation() public view {
        uint256 n = handler.agreementCount();
        uint256 sumLocked;
        uint256 sumClaimable;
        uint256 sumFunded;
        for (uint256 i = 0; i < n; ++i) {
            uint256 id = handler.agreementIds(i);
            (uint256 funded,,,,) = escrow.getAccount(id);
            sumFunded += funded;
            sumLocked += escrow.lockedOf(id);
            sumClaimable += escrow.claimable(id, handler.FUNDER()) + escrow.claimable(id, handler.RECIPIENT());
        }
        assertEq(sumLocked + sumClaimable, escrow.totalLiabilities());
        assertEq(sumFunded, escrow.totalLiabilities() + handler.totalClaimed());
    }

    /// INV-05: no milestone settled twice; terminal states never change; on-chain settledCount matches.
    function invariant_NoDoubleSettlement() public view {
        assertFalse(handler.terminalStateChanged());
        uint256 n = handler.agreementCount();
        for (uint256 i = 0; i < n; ++i) {
            uint256 id = handler.agreementIds(i);
            uint256 terminal;
            for (uint256 m = 0; m < handler.milestoneCountOf(id); ++m) {
                assertLe(handler.settlementsObserved(id, m), 1);
                MilestoneStatus s = escrow.getMilestone(id, m).status;
                if (s == MilestoneStatus.Approved || s == MilestoneStatus.Resolved || s == MilestoneStatus.Refunded) {
                    terminal++;
                    assertEq(handler.settlementsObserved(id, m), 1);
                }
            }
            (,,, uint8 settled,) = escrow.getAccount(id);
            assertEq(settled, terminal);
        }
    }

    /// INV-06 / 08 / 10 / 13 / 17: no attacker call, over-allocation, second refund or mis-sized claim ever succeeded.
    function invariant_NoUnauthorizedSuccess() public view {
        assertFalse(handler.attackerSucceeded());
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {Address} from "@openzeppelin/contracts/utils/Address.sol";
import {MilestoneEscrow} from "../escrow/MilestoneEscrow.sol";
import {IEscrowGovernance} from "../interfaces/IEscrowGovernance.sol";
import {IProjectRegistry} from "../interfaces/IProjectRegistry.sol";

/// @title EscrowCEIHarness — TEST HELPER ONLY, NOT PART OF THE PROTOCOL (ATK-01 mutation proof)
/// @notice Test-only subclass of the PRODUCTION MilestoneEscrow (no production code is modified). It adds two entry
///         points that exist only here:
///         - `unguardedClaim`: the production `_claim` (CEI order) WITHOUT the `nonReentrant` modifier. Models the
///           mutant "reentrancy guard removed" and shows CEI alone still prevents a double payout.
///         - `vulnerableClaim`: a deliberately broken claim that pays BEFORE zeroing the balance (interaction before
///           effects). Positive control: proves the ATK-01 test detects a real double payout when CEI is violated.
///         Never deployed by the deployment scripts.
contract EscrowCEIHarness is MilestoneEscrow {
    constructor(IEscrowGovernance governance_, IProjectRegistry registry_) MilestoneEscrow(governance_, registry_) {}

    /// @notice Production claim logic minus the reentrancy guard (mutation: guard removed, CEI kept).
    function unguardedClaim(uint256 agreementId) external returns (uint256) {
        return _claim(agreementId, payable(msg.sender));
    }

    /// @notice MUTANT with CEI violated (send first, then zero). Exists only to prove the attack test has teeth.
    function vulnerableClaim(uint256 agreementId) external returns (uint256 amount) {
        amount = claimable[agreementId][msg.sender];
        if (amount == 0) revert NothingToClaim();
        Address.sendValue(payable(msg.sender), amount); // interaction BEFORE effects (deliberate bug)
        claimable[agreementId][msg.sender] = 0;
        totalLiabilities -= amount;
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

/// @dev Minimal hook surface the forgeries call (kept local so the helper does not depend on production internals).
interface IEscrowHooks {
    function markDisputed(uint256 agreementId, uint256 milestoneId, address opener) external returns (uint256);
    function settleDispute(uint256 agreementId, uint256 milestoneId, uint256 toRecipient, uint256 toFunder, bool t)
        external;
    function setDisputeResolver(address resolver) external;
}

interface IRegistryHooks {
    function onEscrowFunded(uint256 agreementId) external returns (uint8);
    function markCompleted(uint256 agreementId) external;
    function setEscrow(address escrow) external;
}

/// @title ForgedResolver — TEST HELPER ONLY, NOT PART OF THE PROTOCOL (ATK-03, ATK-08, T-05)
/// @notice A fake DisputeResolver. It advertises whatever escrow/registry/governance the attacker chooses (to try to
///         pass the wiring consistency checks) and calls the escrow's resolver-only hooks directly.
contract ForgedResolver {
    address public escrow;
    address public registry;
    address public governance;

    constructor(address escrow_, address registry_, address governance_) {
        escrow = escrow_;
        registry = registry_;
        governance = governance_;
    }

    function forgeSettle(uint256 agreementId, uint256 milestoneId, uint256 toRecipient, uint256 toFunder) external {
        IEscrowHooks(escrow).settleDispute(agreementId, milestoneId, toRecipient, toFunder, false);
    }

    function forgeMarkDisputed(uint256 agreementId, uint256 milestoneId, address opener) external {
        IEscrowHooks(escrow).markDisputed(agreementId, milestoneId, opener);
    }
}

/// @title ForgedEscrow — TEST HELPER ONLY, NOT PART OF THE PROTOCOL (T-05)
/// @notice A fake MilestoneEscrow that calls the registry's escrow-only lifecycle hooks directly.
contract ForgedEscrow {
    address public registry;
    address public governance;

    constructor(address registry_, address governance_) {
        registry = registry_;
        governance = governance_;
    }

    function forgeFunded(uint256 agreementId) external {
        IRegistryHooks(registry).onEscrowFunded(agreementId);
    }

    function forgeCompleted(uint256 agreementId) external {
        IRegistryHooks(registry).markCompleted(agreementId);
    }
}

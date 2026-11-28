// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {IEscrowGovernance} from "../interfaces/IEscrowGovernance.sol";

/// @title GovernedModule
/// @notice Abstract base shared by ProjectRegistry, MilestoneEscrow and DisputeResolver. It binds a module to the
///         single EscrowGovernance instance and provides the protocol-wide pause check, the global-role check and
///         the post-pause timeout grace check, so the three modules enforce identical semantics from one
///         implementation (docs/CONTRACT_DESIGN.md §2.1).
/// @dev Composition with the governance contract (one shared role registry + one shared pause flag) and
///      inheritance of the checks that query it.
abstract contract GovernedModule {
    /// @dev OpenZeppelin AccessControl's DEFAULT_ADMIN_ROLE (0x00), held by exactly one account in EscrowGovernance.
    bytes32 internal constant GOVERNANCE_ADMIN_ROLE = 0x00;

    /// @notice The governance contract whose roles and pause flag this module obeys.
    IEscrowGovernance public immutable governance;

    /// @notice A state-changing protocol action was attempted while governance is paused.
    error ProtocolPaused();
    /// @notice `caller` lacks the global governance `role` required for this admin action.
    error UnauthorizedGovernanceCaller(address caller, bytes32 role);
    /// @notice A timeout action was attempted before `enabledAt` (post-pause grace, SRS §7.6).
    error PostPauseGraceActive(uint256 enabledAt);
    /// @notice A required address argument was the zero address.
    error ZeroAddress();

    /// @param governance_ The EscrowGovernance instance (immutable for the module's lifetime).
    constructor(IEscrowGovernance governance_) {
        if (address(governance_) == address(0)) revert ZeroAddress();
        governance = governance_;
    }

    /// @dev Reverts with ProtocolPaused while the (auto-expiring) governance pause is in force.
    modifier whenProtocolNotPaused() {
        _requireProtocolNotPaused();
        _;
    }

    /// @dev Reverts unless msg.sender holds `role` in EscrowGovernance.
    modifier onlyGovernanceRole(bytes32 role) {
        _checkGovernanceRole(role);
        _;
    }

    function _requireProtocolNotPaused() internal view {
        if (governance.paused()) revert ProtocolPaused();
    }

    function _checkGovernanceRole(bytes32 role) internal view {
        if (!governance.hasRole(role, msg.sender)) revert UnauthorizedGovernanceCaller(msg.sender, role);
    }

    /// @dev Timeout actions (auto-approval, deadline refunds, activation expiry, arbitration timeout) must wait for
    ///      the post-pause grace period so parties can react to anything that "matured" during a pause.
    function _requireTimeoutsEnabled() internal view {
        uint64 enabledAt = governance.timeoutsEnabledAt();
        if (block.timestamp < enabledAt) revert PostPauseGraceActive(enabledAt);
    }
}

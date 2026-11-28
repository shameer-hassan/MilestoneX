// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {AccessControlDefaultAdminRules} from
    "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {IEscrowGovernance} from "../interfaces/IEscrowGovernance.sol";

/// @title EscrowGovernance
/// @notice Global roles, approved-arbitrator registry and bounded emergency pause for MilestoneX.
/// @dev Inheritance:
///      - AccessControlDefaultAdminRules: a single DEFAULT_ADMIN_ROLE holder with two-step, delayed transfer;
///        ARBITRATOR_ROLE is administered by ARBITRATOR_MANAGER_ROLE (role-admin hierarchy).
///      - Pausable, with `paused()` OVERRIDDEN so a pause expires automatically after MAX_PAUSE_DURATION.
///      This contract holds no ETH and cannot move user funds. Withdrawals in MilestoneEscrow ignore the pause.
contract EscrowGovernance is IEscrowGovernance, AccessControlDefaultAdminRules, Pausable {
    /// @inheritdoc IEscrowGovernance
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    /// @inheritdoc IEscrowGovernance
    bytes32 public constant ARBITRATOR_MANAGER_ROLE = keccak256("ARBITRATOR_MANAGER_ROLE");
    /// @inheritdoc IEscrowGovernance
    bytes32 public constant ARBITRATOR_ROLE = keccak256("ARBITRATOR_ROLE");

    /// @inheritdoc IEscrowGovernance
    uint64 public constant MAX_PAUSE_DURATION = 7 days;
    /// @inheritdoc IEscrowGovernance
    uint64 public constant PAUSE_COOLDOWN = 1 days;
    /// @inheritdoc IEscrowGovernance
    uint64 public constant POST_PAUSE_GRACE = 1 days;

    /// @notice Timestamp of the most recent `pause()` (0 if never paused).
    uint64 public pausedAt;
    /// @notice Timestamp of the most recent explicit `unpause()` (0 if never unpaused explicitly).
    uint64 public lastUnpauseTime;

    /// @param initialAdminDelay Delay (seconds) for default-admin transfers (0 locally, 1 day on Sepolia; DEC-C08).
    /// @param initialAdmin Initial DEFAULT_ADMIN_ROLE holder; also receives PAUSER_ROLE and ARBITRATOR_MANAGER_ROLE
    ///        for bootstrap and may hand them to other accounts later.
    constructor(uint48 initialAdminDelay, address initialAdmin)
        AccessControlDefaultAdminRules(initialAdminDelay, initialAdmin)
    {
        _grantRole(PAUSER_ROLE, initialAdmin);
        _grantRole(ARBITRATOR_MANAGER_ROLE, initialAdmin);
        _setRoleAdmin(ARBITRATOR_ROLE, ARBITRATOR_MANAGER_ROLE);
    }

    /// @notice Pause every protocol action except claims. Expires automatically after MAX_PAUSE_DURATION.
    /// @dev Reverts with EnforcedPause if already paused, or PauseCooldownActive within PAUSE_COOLDOWN of the end
    ///      of the previous pause.
    function pause() external onlyRole(PAUSER_ROLE) {
        if (pausedAt != 0) {
            uint64 previousEnd = effectiveUnpauseTime();
            // previousEnd == 0 here means a pause is still in force; _pause() below reverts with EnforcedPause.
            if (previousEnd != 0 && block.timestamp < uint256(previousEnd) + PAUSE_COOLDOWN) {
                revert PauseCooldownActive(uint256(previousEnd) + PAUSE_COOLDOWN);
            }
        }
        _pause(); // whenNotPaused uses the overridden paused(), so an expired pause can be re-armed
        pausedAt = uint64(block.timestamp);
    }

    /// @notice Lift an active (non-expired) pause early.
    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause(); // whenPaused uses the overridden paused(): reverts ExpectedPause once the pause has expired
        lastUnpauseTime = uint64(block.timestamp);
    }

    /// @notice True while a pause is in force and has not yet reached MAX_PAUSE_DURATION.
    function paused() public view override(IEscrowGovernance, Pausable) returns (bool) {
        return super.paused() && block.timestamp < uint256(pausedAt) + MAX_PAUSE_DURATION;
    }

    /// @notice When the latest pause ended: the explicit unpause time, or the automatic expiry time.
    /// @return 0 if never paused, or while a pause is still in force.
    function effectiveUnpauseTime() public view returns (uint64) {
        if (super.paused()) {
            uint64 expiry = pausedAt + MAX_PAUSE_DURATION;
            return block.timestamp >= expiry ? expiry : 0;
        }
        return lastUnpauseTime;
    }

    /// @notice Earliest timestamp at which timeout actions are allowed.
    /// @return 0 if never paused; type(uint64).max while paused; otherwise end of pause + POST_PAUSE_GRACE.
    function timeoutsEnabledAt() external view returns (uint64) {
        if (pausedAt == 0) return 0;
        if (paused()) return type(uint64).max;
        return effectiveUnpauseTime() + POST_PAUSE_GRACE;
    }

    /// @notice True if `account` currently holds ARBITRATOR_ROLE (the approved-arbitrator registry).
    function isApprovedArbitrator(address account) external view returns (bool) {
        return hasRole(ARBITRATOR_ROLE, account);
    }
}

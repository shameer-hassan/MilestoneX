// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

/// @title IEscrowGovernance
/// @notice Global roles, approved-arbitrator registry and emergency pause queried by every MilestoneX module.
/// @dev Implemented in D2 by `EscrowGovernance is AccessControlDefaultAdminRules, Pausable`.
///      Role-change and pause events are the OpenZeppelin ones (RoleGranted, RoleRevoked, Paused, Unpaused, ...).
///      See docs/CONTRACT_DESIGN.md §5.1 and docs/SECURITY_DESIGN.md §7–§8.
interface IEscrowGovernance is IAccessControl {
    /// @notice `pause()` called before the cooldown after the previous pause ended.
    error PauseCooldownActive(uint256 availableAt);

    function PAUSER_ROLE() external view returns (bytes32);
    function ARBITRATOR_MANAGER_ROLE() external view returns (bytes32);
    function ARBITRATOR_ROLE() external view returns (bytes32);
    function MAX_PAUSE_DURATION() external view returns (uint64);
    function PAUSE_COOLDOWN() external view returns (uint64);
    function POST_PAUSE_GRACE() external view returns (uint64);

    /// @notice Emergency stop of all protocol actions except claims. Auto-expires after MAX_PAUSE_DURATION.
    function pause() external;

    /// @notice Lift the pause early.
    function unpause() external;

    /// @notice True while a pause is in force and has not yet expired.
    function paused() external view returns (bool);

    /// @notice Time the latest pause ended (explicit unpause or expiry); 0 if never paused.
    function effectiveUnpauseTime() external view returns (uint64);

    /// @notice Earliest timestamp at which timeout actions are allowed (0 if never paused).
    function timeoutsEnabledAt() external view returns (uint64);

    /// @notice True if `account` currently holds ARBITRATOR_ROLE.
    function isApprovedArbitrator(address account) external view returns (bool);
}

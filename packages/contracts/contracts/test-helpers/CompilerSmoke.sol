// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {BPS_DENOMINATOR, MilestoneStatus} from "../types/MilestoneXTypes.sol";

/// @title CompilerSmoke — TEST HELPER ONLY, NOT PART OF THE PROTOCOL
/// @notice D1 toolchain smoke test. It proves that: (1) solc 0.8.38 + evmVersion "prague" compile the shared
///         types and OpenZeppelin 5.6.1 imports, (2) EIP-1153 transient storage (ReentrancyGuardTransient)
///         executes on the simulated network, (3) viem deployment, coverage instrumentation and Solidity
///         fuzz/invariant tests work. Never deploy outside tests. Will be excluded from coverage/Slither in D2.
contract CompilerSmoke is ReentrancyGuardTransient {
    error BpsTooHigh(uint256 bps);

    event Incremented(address indexed caller, uint256 newValue);

    uint256 public counter;

    /// @notice Same arithmetic the DisputeResolver timeout split will use (SRS §7.4): floor for the
    ///         recipient, remainder to the funder, so the two parts always sum to `amount`.
    function timeoutSplit(uint256 amount, uint16 bps) external pure returns (uint256 toRecipient, uint256 toFunder) {
        if (bps > BPS_DENOMINATOR) revert BpsTooHigh(bps);
        toRecipient = (amount * bps) / BPS_DENOMINATOR;
        toFunder = amount - toRecipient;
    }

    /// @notice Exercises the transient-storage reentrancy guard.
    function guardedIncrement() external nonReentrant returns (uint256 newValue) {
        newValue = ++counter;
        emit Incremented(msg.sender, newValue);
    }

    /// @notice Exercises the shared enum: terminal milestone states (INV-05).
    function isTerminal(MilestoneStatus status) external pure returns (bool) {
        return status == MilestoneStatus.Approved || status == MilestoneStatus.Resolved
            || status == MilestoneStatus.Refunded;
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

/// @title ReentrantClaimer — TEST HELPER ONLY, NOT PART OF THE PROTOCOL (ATK-01)
/// @notice Malicious agreement party. `execute` lets it act as recipient/funder; its `receive()` re-enters a
///         configurable target call (same-function, cross-function or cross-contract reentrancy). In `bubble` mode it
///         re-throws the inner revert so the outer claim fails; otherwise it swallows it and lets the outer claim
///         finish, recording what it saw. Never deployed by the deployment scripts.
contract ReentrantClaimer {
    address public target;
    bytes public reenterData;
    bool public bubble;
    uint256 public attempts;
    bool public lastReentryOk;
    bytes public lastRevertData;
    /// @dev Optional read-only-reentrancy probe: staticcall made during receive(), result stored.
    address public probeTarget;
    bytes public probeData;
    bytes public probeResult;

    function configure(address target_, bytes calldata data, bool bubble_) external {
        target = target_;
        reenterData = data;
        bubble = bubble_;
    }

    function setProbe(address probeTarget_, bytes calldata data) external {
        probeTarget = probeTarget_;
        probeData = data;
    }

    /// @notice Perform an arbitrary call as this contract (bubbles reverts).
    function execute(address to, uint256 value, bytes calldata data) external payable returns (bytes memory) {
        (bool ok, bytes memory ret) = to.call{value: value}(data);
        if (!ok) {
            assembly {
                revert(add(ret, 0x20), mload(ret))
            }
        }
        return ret;
    }

    receive() external payable {
        if (probeTarget != address(0)) {
            (, probeResult) = probeTarget.staticcall(probeData);
        }
        if (target == address(0) || attempts > 0) return; // re-enter once per transfer chain
        attempts += 1;
        (bool ok, bytes memory ret) = target.call(reenterData);
        lastReentryOk = ok;
        lastRevertData = ret;
        if (!ok && bubble) {
            assembly {
                revert(add(ret, 0x20), mload(ret))
            }
        }
    }
}

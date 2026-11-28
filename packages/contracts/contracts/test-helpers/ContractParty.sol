// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

/// @title ContractParty — TEST HELPER ONLY, NOT PART OF THE PROTOCOL
/// @notice A smart-contract account that can act as an agreement party (via `execute`) and whose ETH-receive
///         behaviour is configurable: accept, reject (failed-withdrawal tests, INV-16) or re-enter a target call
///         (reentrancy tests, INV-12). Never deployed by deployment scripts.
contract ContractParty {
    enum ReceiveMode {
        Accept,
        Reject,
        Reenter
    }

    error EtherRejected();

    ReceiveMode public mode;
    address public reenterTarget;
    bytes public reenterData;
    bool public reentrySucceeded;
    bytes public reentryRevertData;

    /// @notice Configure how `receive()` behaves.
    function setMode(ReceiveMode mode_, address target, bytes calldata data) external {
        mode = mode_;
        reenterTarget = target;
        reenterData = data;
    }

    /// @notice Perform an arbitrary call as this contract (bubbles reverts).
    function execute(address target, uint256 value, bytes calldata data) external payable returns (bytes memory) {
        (bool ok, bytes memory ret) = target.call{value: value}(data);
        if (!ok) {
            assembly {
                revert(add(ret, 0x20), mload(ret))
            }
        }
        return ret;
    }

    receive() external payable {
        if (mode == ReceiveMode.Reject) revert EtherRejected();
        if (mode == ReceiveMode.Reenter) {
            (bool ok, bytes memory ret) = reenterTarget.call(reenterData);
            reentrySucceeded = ok;
            reentryRevertData = ret;
            if (!ok) {
                // Bubble the guard's revert so the outer transfer (and the whole claim) fails.
                assembly {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
        }
    }
}

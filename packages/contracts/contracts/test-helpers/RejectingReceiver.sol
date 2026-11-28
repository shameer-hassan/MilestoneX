// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

/// @title RejectingReceiver — TEST HELPER ONLY, NOT PART OF THE PROTOCOL (ATK-06)
/// @notice Agreement party whose `receive()` always reverts, so any ETH push to it fails. Tests that a failing
///         beneficiary cannot block other parties (INV-16) and can redirect with `claimTo`.
contract RejectingReceiver {
    error EtherRejected();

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
        revert EtherRejected();
    }
}

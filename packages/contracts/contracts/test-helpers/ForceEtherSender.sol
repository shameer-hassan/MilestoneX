// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

/// @title ForceEtherSender — TEST HELPER ONLY, NOT PART OF THE PROTOCOL
/// @notice Force-sends its ETH to `target` with SELFDESTRUCT in the constructor. Under EIP-6780 the balance is
///         still transferred, bypassing the target's missing receive(). Used to test INV-15 (unexpected ETH).
contract ForceEtherSender {
    constructor(address payable target) payable {
        selfdestruct(target);
    }
}

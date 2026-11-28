// SPDX-License-Identifier: MIT
pragma solidity 0.8.38;

import {Test} from "forge-std/Test.sol";
import {CompilerSmoke} from "../contracts/test-helpers/CompilerSmoke.sol";
import {MilestoneStatus} from "../contracts/types/MilestoneXTypes.sol";

/// @notice D1 probe for Hardhat 3 Solidity-test support (decision Q4): unit, fuzz and invariant tests.
contract CompilerSmokeTest is Test {
    CompilerSmoke internal smoke;

    function setUp() public {
        smoke = new CompilerSmoke();
        targetContract(address(smoke));
    }

    function test_TerminalStates() public view {
        assertTrue(smoke.isTerminal(MilestoneStatus.Approved));
        assertTrue(smoke.isTerminal(MilestoneStatus.Resolved));
        assertTrue(smoke.isTerminal(MilestoneStatus.Refunded));
        assertFalse(smoke.isTerminal(MilestoneStatus.Pending));
        assertFalse(smoke.isTerminal(MilestoneStatus.Disputed));
    }

    function test_RevertWhen_BpsTooHigh() public {
        vm.expectRevert(abi.encodeWithSelector(CompilerSmoke.BpsTooHigh.selector, uint256(10_001)));
        smoke.timeoutSplit(1 ether, 10_001);
    }

    /// Fuzz: the timeout split conserves the disputed amount and never over-allocates (INV-10 shape).
    function testFuzz_TimeoutSplitConserves(uint128 amount, uint16 bps) public view {
        bps = uint16(bound(bps, 0, 10_000));
        (uint256 toRecipient, uint256 toFunder) = smoke.timeoutSplit(amount, bps);
        assertEq(toRecipient + toFunder, amount);
        assertLe(toRecipient, amount);
    }

    /// Invariant (stateful fuzzing over CompilerSmoke's public functions): the counter equals the number
    /// of successful increments, so it can never exceed the call count. Proves `invariant_*` support.
    uint256 internal lastSeen;

    function invariant_CounterIsMonotonic() public {
        uint256 current = smoke.counter();
        assertGe(current, lastSeen);
        lastSeen = current;
    }
}

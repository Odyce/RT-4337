// SPDX-License-Identifier: MIT
pragma solidity ^0.8.23;

import {Test} from "forge-std/Test.sol";
import {Counter} from "../src/Counter.sol";

contract CounterTest is Test {
    Counter public counter;
    address public smartAccount = makeAddr("smartAccount");

    function setUp() public {
        counter = new Counter();
    }

    function test_InitialCountIsZero() public view {
        assertEq(counter.getCount(smartAccount), 0);
    }

    function test_IncrementIncreasesCount() public {
        // On simule un appel depuis l'adresse smartAccount
        vm.prank(smartAccount);
        counter.increment();
        assertEq(counter.getCount(smartAccount), 1);
    }

    function test_EachAccountHasOwnCount() public {
        address otherAccount = makeAddr("otherAccount");

        vm.prank(smartAccount);
        counter.increment();

        vm.prank(smartAccount);
        counter.increment();

        vm.prank(otherAccount);
        counter.increment();

        // smartAccount = 2, otherAccount = 1 — les compteurs sont indépendants
        assertEq(counter.getCount(smartAccount), 2);
        assertEq(counter.getCount(otherAccount), 1);
    }
}

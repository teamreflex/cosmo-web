import {
  address,
  array,
  bool,
  bytes,
  bytes32,
  struct,
  uint256,
} from "@subsquid/evm-codec";
import { event, func, indexed } from "./abi.support.js";

/**
 * EntryPoint v0.7 and v0.8, each at the same address on every chain. Both
 * share handleOps and UserOperationEvent below.
 */
export const ENTRY_POINTS: readonly string[] = [
  "0x0000000071727de22e5e9d8baf0edac6f37da032",
  "0x4337084d9e255ff0702461cf8895ce9e3b5ff108",
];

/** handleOps((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes)[],address) on EntryPoint v0.7 and v0.8 */
export const handleOps = func("0x765e827f", {
  ops: array(
    struct({
      sender: address,
      nonce: uint256,
      initCode: bytes,
      callData: bytes,
      accountGasLimits: bytes32,
      preVerificationGas: uint256,
      gasFees: bytes32,
      paymasterAndData: bytes,
      signature: bytes,
    }),
  ),
  beneficiary: address,
});

/** UserOperationEvent(bytes32,address,address,uint256,bool,uint256,uint256) on EntryPoint v0.7 and v0.8 */
export const UserOperationEvent = event(
  "0x49628fd1471006c1482da88028e9ce4dbb080b815c9b0344d39e5a8e6ec1419f",
  {
    userOpHash: indexed(bytes32),
    sender: indexed(address),
    paymaster: indexed(address),
    nonce: uint256,
    success: bool,
    actualGasCost: uint256,
    actualGasUsed: uint256,
  },
);

/** execute(address,uint256,bytes) on SimpleAccount v0.7 and v0.8 */
export const execute = func("0xb61d27f6", {
  dest: address,
  value: uint256,
  func: bytes,
});

/** executeBatch(address[],uint256[],bytes[]) on SimpleAccount v0.7 */
export const executeBatchV7 = func("0x47e1da2a", {
  dest: array(address),
  value: array(uint256),
  func: array(bytes),
});

/** executeBatch((address,uint256,bytes)[]) on SimpleAccount v0.8 */
export const executeBatchV8 = func("0x34fcd5be", {
  calls: array(struct({ target: address, value: uint256, data: bytes })),
});

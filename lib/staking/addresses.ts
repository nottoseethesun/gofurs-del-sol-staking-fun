/**
 * The addresses the staking program and the token program work out
 * from other addresses: a stake's receipt, and a wallet's token
 * account.
 *
 * A wallet's stakes are numbered from 0. A stake's receipt lives at an
 * address made from the wallet, the stake pool and the stake's number.
 * So the app finds a wallet's stakes by reading those addresses, with
 * no search of the chain.
 *
 * @module
 */
import {
  getAddressEncoder,
  getProgramDerivedAddress,
  getU32Encoder,
  getUtf8Encoder,
  type Address,
} from "@solana/kit";
import {
  TOKEN_PROGRAM_ADDRESS,
  findAssociatedTokenPda,
} from "@solana-program/token";

/** The text that ends the seeds of a receipt's address. */
const RECEIPT_SEED = "stakeDepositReceipt";

/**
 * The address of a stake's receipt.
 *
 * @param program - The staking program.
 * @param owner - The wallet the stake belongs to.
 * @param stakePool - The stake pool.
 * @param nonce - The stake's number among the wallet's stakes.
 * @returns The receipt's address.
 */
export async function receiptAddress(
  program: Address,
  owner: Address,
  stakePool: Address,
  nonce: number,
): Promise<Address> {
  const addresses = getAddressEncoder();
  const [found] = await getProgramDerivedAddress({
    programAddress: program,
    seeds: [
      addresses.encode(owner),
      addresses.encode(stakePool),
      getU32Encoder().encode(nonce),
      getUtf8Encoder().encode(RECEIPT_SEED),
    ],
  });
  return found;
}

/**
 * The addresses of a wallet's first receipts, in order.
 *
 * @param program - The staking program.
 * @param owner - The wallet.
 * @param stakePool - The stake pool.
 * @param count - How many, from number 0.
 * @returns The receipt address of each number.
 */
export async function receiptAddresses(
  program: Address,
  owner: Address,
  stakePool: Address,
  count: number,
): Promise<ReadonlyArray<Address>> {
  return Promise.all(
    Array.from({ length: count }, async (_, nonce) =>
      receiptAddress(program, owner, stakePool, nonce),
    ),
  );
}

/**
 * The address of a wallet's token account for one token: its
 * associated token account, which every wallet app uses.
 *
 * @param owner - The wallet.
 * @param mint - The token.
 * @returns The token account's address.
 */
export async function tokenAccountAddress(
  owner: Address,
  mint: Address,
): Promise<Address> {
  const [found] = await findAssociatedTokenPda({
    owner,
    mint,
    tokenProgram: TOKEN_PROGRAM_ADDRESS,
  });
  return found;
}

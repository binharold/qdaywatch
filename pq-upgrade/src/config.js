// Everything this demo trusts, in one place. SEPOLIA ONLY.
// Class hashes are the ones starknet-pq-account pins in release/testnet-v1.json (source commit
// 4832ddd0, OpenZeppelin cairo-pq-verifiers bece5c07). None of them is declared on mainnet, so an
// upgrade that reached mainnet by mistake would revert instead of changing the account.

export const SEPOLIA = "0x534e5f5345504f4c4941"; // "SN_SEPOLIA"
export const MAINNET = "0x534e5f4d41494e"; // "SN_MAIN"

export const RPCS = [
  "https://starknet-sepolia-rpc.publicnode.com",
  "https://api.zan.top/public/starknet-sepolia/rpc/v0_10",
];

/** HybridMigratableAccount: the class an existing account upgrades to. */
export const MIGRATABLE_CLASS = "0x5faf94f20ce4b58b22805b4199b889adb302904301890d3d723bea7b62a9f72";

/** The verifier installed at migration: OpenZeppelin's unpatched SHAKE-256 Falcon-512 verifier
 *  (HybridShakeAccount, "shake-baseline"), the release default. */
export const VERIFIER_CLASS = "0x2255fc213bf39d1df2129c9e068b363f2b11a27b70b4b2c48df8ea4275f1c92";

/** Verifiers this page can sign for (both use the standard SHAKE-256 hash-to-point). */
export const SHAKE_VERIFIERS = {
  "0x2255fc213bf39d1df2129c9e068b363f2b11a27b70b4b2c48df8ea4275f1c92": "OpenZeppelin Falcon-512, SHAKE-256",
  "0x333aa6a603a1edcf37867d774d65220528e684ed496f5d8a73ce24fcafb0fb1": "Falcon-512, SHAKE-256 (Provably Fast small)",
};

export const STRK = "0x04718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d";
export const VOYAGER = "https://sepolia.voyager.online";
export const FAUCET = "https://faucet.starknet.io";
export const KIT_REPO = "https://github.com/0xjuno/starknet-pq-account";
export const OZ_REPO = "https://github.com/OpenZeppelin/cairo-pq-verifiers";

/** Minimum STRK we ask for before the upgrade: the migration uses roughly 50M to 150M L2 gas. */
export const MIN_STRK_FOR_UPGRADE = 3n * 10n ** 18n;

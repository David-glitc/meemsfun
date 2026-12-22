/** Tokens we show by logo. Each logo is the token's own, from the lists that Solana apps share. */
export type KnownToken = {
  readonly symbol: string;
  readonly mint: string;
  readonly icon: string;
  readonly kind: "coin" | "dollar" | "stock";
};

export const KNOWN_TOKENS: readonly KnownToken[] = [
  {
    symbol: "SOL",
    mint: "So11111111111111111111111111111111111111112",
    icon: "https://coin-images.coingecko.com/coins/images/21629/large/solana.jpg",
    kind: "coin",
  },
  {
    symbol: "USDC",
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    icon: "https://coin-images.coingecko.com/coins/images/6319/large/usdc.png",
    kind: "dollar",
  },
  {
    symbol: "USDT",
    mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    icon: "https://coin-images.coingecko.com/coins/images/325/large/Tether.png",
    kind: "dollar",
  },
  {
    symbol: "NVDAx",
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    icon: "https://static.datapi.jup.ag/token-icons/5550a81a36c9cce2af5d8b738bcf665c7b4da250a4652dd025107a5d6f0b9458.webp",
    kind: "stock",
  },
  {
    symbol: "TSLAx",
    mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
    icon: "https://static.datapi.jup.ag/token-icons/e1d90902b191d70826c331e81dee1c19bf7d8884e436626153ff09397c36d278.webp",
    kind: "stock",
  },
  {
    symbol: "AAPLx",
    mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp",
    icon: "https://static.datapi.jup.ag/token-icons/90317b8915c9a1527a0b6380150503edec7d75b5040220e8c9e7932239cf2675.webp",
    kind: "stock",
  },
  {
    symbol: "GOOGLx",
    mint: "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN",
    icon: "https://static.datapi.jup.ag/token-icons/12d3b57880ed15dda32a5f89564aa9adf6e30f5dd8a44d1a645b3dc00f7e45be.webp",
    kind: "stock",
  },
  {
    symbol: "SPYx",
    mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
    icon: "https://static.datapi.jup.ag/token-icons/4d04cfdd8396f0c9274d49f135a458b7d4726cc098e3fc69bb3b4124eb24a2f2.webp",
    kind: "stock",
  },
  {
    symbol: "WIF",
    mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    icon: "https://static.datapi.jup.ag/token-icons/485a5bf35f136e6a00400c38e1f9a40dd1289c98bbe52eed6da47378f065c4bc.webp",
    kind: "coin",
  },
  {
    symbol: "POPCAT",
    mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
    icon: "https://static.datapi.jup.ag/token-icons/7079c4bc49c3527b333c9c483335c7d80c052f3e66d94f903ce1a2cbaecdf553.webp",
    kind: "coin",
  },
  {
    symbol: "PENGU",
    mint: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv",
    icon: "https://static.datapi.jup.ag/token-icons/108a00de537962c1ee525997222af5639243507d92d4a7a116deb77226f7bf87.webp",
    kind: "coin",
  },
  {
    symbol: "JUP",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    icon: "https://static.datapi.jup.ag/token-icons/12254fdd34fa9a0ad62075bd3872df61e28584f9519fe00c744b71b514d4c3d7.webp",
    kind: "coin",
  },
];

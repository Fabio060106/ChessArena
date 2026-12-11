/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  // le package partagé est livré en TypeScript source
  transpilePackages: ["@chessarena/shared"],
  // lecture des cours : la page est isolée (COOP/COEP) pour que l'ordinateur calcule sur plusieurs cœurs
  // (Stockfish multi-thread a besoin de SharedArrayBuffer) ; la page ne charge rien d'un autre site
  async headers() {
    const isolate = [
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
    ];
    return [
      { source: "/repertoire/cours/:path*", headers: isolate },
      // tactique : l'analyse de tes parties tourne aussi sur plusieurs cœurs
      { source: "/tactique", headers: isolate },
      { source: "/stockfish/:path*", headers: [...isolate, { key: "Cross-Origin-Resource-Policy", value: "same-origin" }] },
    ];
  },
};

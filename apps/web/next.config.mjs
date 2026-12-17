/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  // le package partagé est livré en TypeScript source
  transpilePackages: ["@chessarena/shared"],
  // lecture des cours : la page est isolée (COOP/COEP) pour que l'ordinateur calcule sur plusieurs cœurs
  // (Stockfish multi-thread a besoin de SharedArrayBuffer) ; la page ne charge rien d'un autre site
  // anciennes adresses : rubriques retirées ou regroupées dans les cinq pôles
  async redirects() {
    return [
      { source: "/entrainement", destination: "/progresser", permanent: false },
      { source: "/diagnostic", destination: "/tactique", permanent: false },
      { source: "/finales", destination: "/bibliotheque", permanent: false },
      { source: "/semaine", destination: "/history", permanent: false },
      { source: "/bilan", destination: "/progresser", permanent: false },
      { source: "/arme-secrete", destination: "/repertoire", permanent: false },
      { source: "/parties/:path*", destination: "/progresser", permanent: false },
      { source: "/parties", destination: "/progresser", permanent: false },
      { source: "/direct/:path*", destination: "/play", permanent: false },
      { source: "/direct", destination: "/play", permanent: false },
      { source: "/retransmissions/:path*", destination: "/play", permanent: false },
      { source: "/retransmissions", destination: "/play", permanent: false },
    ];
  },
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

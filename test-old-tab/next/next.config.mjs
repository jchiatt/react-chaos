// Each build has a folder of its own, so that one can take the other's place.
export default {
  distDir: `dist-${process.env.NEXT_PUBLIC_BUILD}`,
  experimental: { cpus: 2 },
};

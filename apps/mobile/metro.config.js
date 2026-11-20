// Expo finds the workspace packages (packages/shared) by itself. The native build folders are
// left out: Gradle writes thousands of files there, and watching them makes Metro hang.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
config.resolver.blockList = [
  /[\\/]apps[\\/]mobile[\\/](android|ios)[\\/].*/,
  /[\\/]node_modules[\\/].*[\\/]android[\\/](build|\.cxx)[\\/].*/,
];

module.exports = config;

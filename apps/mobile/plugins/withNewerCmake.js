// Windows + pnpm: the C++ build of native libraries (react-native-screens, worklets...) makes
// file paths longer than 260 characters. The ninja of the default Android CMake (3.22, ninja
// 1.10) cannot work with them ("build.ninja still dirty after 100 tries"); the ninja of CMake
// 3.31 (1.12) can, because Windows long paths are turned on. This plugin makes every native
// library and the app module use CMake 3.31.6 (install it in the Android SDK: cmake/3.31.6).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { withAppBuildGradle, withProjectBuildGradle } = require("expo/config-plugins");

const CMAKE_VERSION = "3.31.6";
const MARK = "// newer CMake for native libraries (plugins/withNewerCmake.js)";
const BLOCK = `
${MARK}
subprojects { sub ->
  sub.plugins.withId("com.android.library") {
    try {
      sub.android.externalNativeBuild.cmake.version = "${CMAKE_VERSION}"
    } catch (ignored) {
      // a project without CMake, or one that is already configured
    }
  }
}
`;

const APP_MARK = "// newer CMake for the app module (plugins/withNewerCmake.js)";

module.exports = function withNewerCmake(config) {
  config = withProjectBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(MARK)) cfg.modResults.contents += BLOCK;
    return cfg;
  });
  // the app module is configured too early for the root block: it gets the version in its own file
  return withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes(APP_MARK)) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /^android \{$/m,
        `android {
    ${APP_MARK}
    externalNativeBuild { cmake { version "${CMAKE_VERSION}" } }`,
      );
    }
    return cfg;
  });
};

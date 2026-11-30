// The app's C++ (React Native codegen for the autolinked libraries) writes object files whose paths embed each
// library's full source path, over 330 characters here, past Windows' 260-character limit. Android's default CMake
// 3.22.1 bundles ninja 1.10.2, which refuses such paths outright. CMake 3.31.6 is named so Gradle installs it (as it
// installed the NDK) with a newer ninja that honours Windows' long-path setting (LongPathsEnabled=1, set once by the
// owner as administrator).
const { withAppBuildGradle } = require('expo/config-plugins');

const CMAKE_VERSION = '3.31.6';
const MARKER = '// HifzAI: CMake with long-path support';

// Adds externalNativeBuild.cmake.version to the app's android block, once
module.exports = function withLongPathCmake(config) {
  return withAppBuildGradle(config, (modConfig) => {
    const contents = modConfig.modResults.contents;
    if (contents.includes(MARKER)) return modConfig;
    const androidBlock = /\nandroid\s*\{/;
    if (!androidBlock.test(contents)) throw new Error('with-long-path-cmake: no android { } block in android/app/build.gradle');
    modConfig.modResults.contents = contents.replace(androidBlock, `\nandroid {\n    ${MARKER}\n    externalNativeBuild { cmake { version "${CMAKE_VERSION}" } }`);
    return modConfig;
  });
};

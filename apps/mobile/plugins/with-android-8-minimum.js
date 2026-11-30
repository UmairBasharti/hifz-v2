// Quran Lab's Android SDK (ai.quranlab:tajweedformer 3.1.5) declares minSdk 26, so the app supports Android 8.0 and
// newer (Expo's default is 24, Android 7). Expo's root plugin keeps a minSdkVersion that is already set, so it is set
// on the root project before that plugin is applied.
const { withProjectBuildGradle } = require('expo/config-plugins');

const MIN_SDK = 26;
const MARKER = '// HifzAI: Quran Lab SDK needs Android 8.0+';

// Puts ext.minSdkVersion above `apply plugin: "expo-root-project"`, once
module.exports = function withAndroid8Minimum(config) {
  return withProjectBuildGradle(config, (modConfig) => {
    const contents = modConfig.modResults.contents;
    if (contents.includes(MARKER)) return modConfig;
    const applyLine = 'apply plugin: "expo-root-project"';
    if (!contents.includes(applyLine)) throw new Error('with-android-8-minimum: android/build.gradle no longer applies expo-root-project');
    modConfig.modResults.contents = contents.replace(applyLine, `${MARKER}\next.minSdkVersion = ${MIN_SDK}\n\n${applyLine}`);
    return modConfig;
  });
};

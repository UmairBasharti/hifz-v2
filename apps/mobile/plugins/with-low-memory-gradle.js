// Gradle settings for building on the owner's 4 GB laptop, where the default build ran the machine out of memory
// (2026-11-19) and a 384 MB metaspace ran out: one worker, the Kotlin compiler inside the Gradle process instead of a separate daemon, a smaller
// heap, and native code for the two CPU types of real Android phones: arm64-v8a (every phone of recent years) and
// armeabi-v7a (older 32-bit phones). Quran Lab's SDK has no 32-bit x86 build; x86_64 runs only emulators and
// Chromebooks, so it waits for the Play Store bundle (Phase 5).
const { withGradleProperties } = require('expo/config-plugins');

const SETTINGS = {
  'org.gradle.jvmargs': '-Xmx1536m -XX:MaxMetaspaceSize=512m -XX:+HeapDumpOnOutOfMemoryError -Dfile.encoding=UTF-8',
  'org.gradle.workers.max': '1',
  'org.gradle.parallel': 'false',
  'kotlin.compiler.execution.strategy': 'in-process',
  reactNativeArchitectures: 'arm64-v8a,armeabi-v7a',
};

// Sets each property in android/gradle.properties, replacing any value the template wrote
module.exports = function withLowMemoryGradle(config) {
  return withGradleProperties(config, (modConfig) => {
    for (const [key, value] of Object.entries(SETTINGS)) {
      modConfig.modResults = modConfig.modResults.filter((item) => !(item.type === 'property' && item.key === key));
      modConfig.modResults.push({ type: 'property', key, value });
    }
    return modConfig;
  });
};

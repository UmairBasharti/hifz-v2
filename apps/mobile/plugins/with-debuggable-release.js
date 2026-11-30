// Tester builds: the release variant (JavaScript bundled inside, so the app runs without the laptop) stays debuggable.
// Our Quran Lab key is a development key, which Quran Lab accepts for self-run builds; the Phase 0 trial app that it
// accepted was debuggable, so these builds keep that. The Play Store build uses the production key, a real upload
// keystore and no debuggable flag (Phase 5): remove this plugin then.
// Code shrinking (R8) is off too: Expo SDK 58 turns it on for release, and it stripped what Room loads by reflection
// (WorkManager's database, used by the SDK for background downloads), so the app crashed on start (2026-11-20).
// The Play Store build turns it back on with keep rules.
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

const MARKER = '// HifzAI tester build: debuggable (development Quran Lab key)';

// Adds `debuggable true` to the release build type (once) and switches code and resource shrinking off
module.exports = function withDebuggableRelease(config) {
  const withoutShrinking = withGradleProperties(config, (modConfig) => {
    for (const key of ['android.enableMinifyInReleaseBuilds', 'android.enableShrinkResourcesInReleaseBuilds']) {
      modConfig.modResults = modConfig.modResults.filter((item) => !(item.type === 'property' && item.key === key));
      modConfig.modResults.push({ type: 'property', key, value: 'false' });
    }
    return modConfig;
  });
  return withAppBuildGradle(withoutShrinking, (modConfig) => {
    const contents = modConfig.modResults.contents;
    if (contents.includes(MARKER)) return modConfig;
    const releaseBlock = /(buildTypes\s*\{[\s\S]*?release\s*\{)/;
    if (!releaseBlock.test(contents)) throw new Error('with-debuggable-release: no release build type found in android/app/build.gradle');
    modConfig.modResults.contents = contents.replace(releaseBlock, `$1\n            ${MARKER}\n            debuggable true`);
    return modConfig;
  });
};

// Signs debug builds with this machine's standard Android debug keystore (~/.android/debug.keystore), the one the
// Phase 0 trial app used. Both are com.hifzai.app, so the dev build installs over the trial app, and the Quran Lab
// apps key, which bound itself to the first app that used it, sees the same app.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

// Copies the keystore over the template's android/app/debug.keystore after prebuild writes it
module.exports = function withSharedDebugKeystore(config) {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const source = path.join(os.homedir(), '.android', 'debug.keystore');
      const target = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'debug.keystore');
      if (fs.existsSync(source)) {
        fs.copyFileSync(source, target);
      } else {
        console.warn(`No ${source}: the dev build will use the template keystore and cannot install over the trial app`);
      }
      return modConfig;
    },
  ]);
};

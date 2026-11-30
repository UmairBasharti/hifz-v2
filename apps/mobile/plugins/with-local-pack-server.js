// Tester builds download the juz packs from the laptop through the USB cable: `adb reverse tcp:8085 tcp:8085` makes
// the phone's localhost:8085 reach `pnpm --filter @hifzai/quran-data serve-packs`. Android refuses plain http by
// default, so this allows it for localhost only; every other address still needs https. Every file is checked against
// the SHA-256 that ships inside the app whatever the address (MUSHAF_DATA §8.2). The release build downloads from our
// https server (Supabase Storage) and can drop this plugin.
const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const CONFIG_NAME = 'network_security_config';
const CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- HifzAI tester build: plain http only to the laptop's pack server through adb reverse -->
<network-security-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">localhost</domain>
    <domain includeSubdomains="false">127.0.0.1</domain>
  </domain-config>
</network-security-config>
`;

// Writes res/xml/network_security_config.xml and points the application at it
module.exports = function withLocalPackServer(config) {
  const withFile = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const xmlDir = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, `${CONFIG_NAME}.xml`), CONFIG_XML);
      return modConfig;
    },
  ]);
  return withAndroidManifest(withFile, (modConfig) => {
    const application = modConfig.modResults.manifest.application?.[0];
    if (application === undefined) throw new Error('with-local-pack-server: no <application> in AndroidManifest.xml');
    application.$['android:networkSecurityConfig'] = `@xml/${CONFIG_NAME}`;
    return modConfig;
  });
};

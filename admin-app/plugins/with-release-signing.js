// Signs release builds with the FastQue Admin key when FASTQUE_ADMIN_KEYSTORE_PROPERTIES points at
// a keystore.properties file (kept outside the repo). Without it, release builds stay debug-signed.
const { withAppBuildGradle } = require("expo/config-plugins");

const MARKER = "// fastque-admin-release-signing";

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes(MARKER)) return cfg;
    gradle = gradle.replace(
      /signingConfigs \{\n(\s+)debug \{/,
      (match, indent) =>
        `signingConfigs {\n${indent}${MARKER}\n${indent}def fqProps = System.getenv("FASTQUE_ADMIN_KEYSTORE_PROPERTIES")\n${indent}if (fqProps != null && file(fqProps).exists()) {\n${indent}    def p = new Properties()\n${indent}    file(fqProps).withInputStream { p.load(it) }\n${indent}    release {\n${indent}        storeFile file(p['storeFile'])\n${indent}        storePassword p['storePassword']\n${indent}        keyAlias p['keyAlias']\n${indent}        keyPassword p['keyPassword']\n${indent}    }\n${indent}}\n${indent}debug {`,
    );
    gradle = gradle.replace(
      /(release \{\n\s+\/\/ Caution![^\n]*\n[^\n]*\n\s+)signingConfig signingConfigs\.debug/,
      "$1signingConfig(signingConfigs.findByName('release') ?: signingConfigs.debug)",
    );
    cfg.modResults.contents = gradle;
    return cfg;
  });
};

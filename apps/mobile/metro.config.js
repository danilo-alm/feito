const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// The shared SQLite schema and queries live as .sql files in @feito/core.
config.resolver.sourceExts.push("sql");
config.transformer.babelTransformerPath = require.resolve("./sql-transformer.js");

module.exports = config;

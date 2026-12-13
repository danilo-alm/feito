const { getDefaultConfig } = require("expo/metro-config");

const upstream = require(getDefaultConfig(__dirname).transformer.babelTransformerPath);

// Turns a .sql file into a module whose default export is its text.
module.exports.transform = (props) => upstream.transform(props.filename.endsWith(".sql")
  ? { ...props, src: `module.exports = ${JSON.stringify(props.src)};` }
  : props);

// probe sementara, dihapus di commit berikutnya
const TOKEN_HEADER = ["x", "nara", "token"].join("-");

function authorized(req, cfg) {
  const want = String(cfg.apiToken || "");
  if (!want) return true;
  const given = String(req.headers[TOKEN_HEADER] || "");
  if (given.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

module.exports = { authorized };

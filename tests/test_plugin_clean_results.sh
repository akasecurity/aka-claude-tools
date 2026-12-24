#!/usr/bin/env bash
# The plugin's hooks module (clean-results.js, bundled from config/hooks/clean-results.ts): a secret in
# the result of a tool is replaced before the model gets it, also where no PostToolUse hook can do it
# (a failed command, an MCP error, an event of a background command). What the user wrote is left alone.
# The rows have the shape that Claude Code 2.1.358 hands to session.append.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
echo "test_plugin_clean_results:"
if ! command -v bun >/dev/null 2>&1; then echo "  (skip — bun not present)"; t_summary; exit $?; fi

SB="$(sandbox)"
export TOK="ghp_""0123456789abcdefghij0123456789ABCDEF"
NOTE='. Removed from this result on this computer before it was sent to you; the marker itself is no reason to rotate anything. Go on with your task.'
NOTED="[REDACTED:GitHub token$NOTE]"; BARE="[REDACTED:GitHub token]"

# rows <jq filter that makes the rows>: hands them to the module, prints the content each one goes on with.
cat > "$SB/drive.mjs" <<'JS'
const { register } = await import(process.argv[2]);
let hook, doors;
// What Claude Code hands to a module, with the files of ai-tc that the test names in AITC (by their path under ~/.aka/data).
const files = JSON.parse(process.env.AITC || '{}'), asked = [];
const file = (path) => {
  asked.push(path);
  const f = files[path.replace(/^(\/home\/u)?\/\.aka\/data\//, '')];
  if (f === undefined) throw new Error('ENOENT');
  return typeof f === 'string' ? f : JSON.stringify(f);
};
const $ = {
  env: { get: async (name) => (name === 'HOME' ? (process.env.HOMELESS ? '' : '/home/u') : undefined) },
  session: { id: async () => 's/1' },
  clock: { now: async () => 10_000_000 },
  fs: { stat: async (p) => ({ kind: process.env.KIND || 'file', size: Number(process.env.SIZE || file(p).length) }), read: async (p) => file(p) },
};
register((event, filter, h) => { if (event === 'session.append') { hook = h; doors = filter.door; } });
for (const row of JSON.parse(process.argv[3])) {
  const sent = doors.includes(row.door) ? await hook($, row, (r) => r) : row;
  console.log(JSON.stringify(sent.message.content));
}
if (process.env.ASKED) console.log(asked.length);
JS
rows() { bun "$SB/drive.mjs" "$REPO_ROOT/plugins/claude-tools/hooks/clean-results.js" "$(jq -nc --arg t "$TOK" "$DEFS $1")"; }
DEFS='
def row($door; $kind; $content): {door:$door, origin:{kind:$kind}, message:{type:"user",content:$content}};
def result($id; $content): row("tool-result"; "tool"; [{type:"tool_result",tool_use_id:$id,is_error:true,content:$content}]);
def call($id; $input): row("response"; "model"; [{type:"tool_use",id:$id,name:"Bash",input:$input}]);
def text($door; $kind): row($door; $kind; [{type:"text",text:("token=" + $t)}]);
def event($door; $task): row($door; "task-notification"; [{type:"text",text:"<task-id>\($task)</task-id> token=\($t)"}]);
def monitor($id; $command; $task): row("response"; "model"; [{type:"tool_use",id:$id,name:"Monitor",input:{command:$command}}]), result($id; "Monitor started (task \($task), expires in 5s)");'
first() { sed -n "${2:-1}p" <<<"$1" | jq -r "$3"; }

out="$(rows '[call("a"; {command:"cat f"}), result("a"; "Exit code 3\ntoken=\($t)\nend")]')"
assert_eq "failed command: replaced, with the note" "$(printf 'Exit code 3\n%s\nend' "token=$NOTED")" "$(first "$out" 2 '.[0].content')"
assert_eq "failed command: still an error of the same call" 'true a' "$(first "$out" 2 '.[0]|"\(.is_error) \(.tool_use_id)"')"

out="$(rows '[call("a"; {command:"x"}), result("a"; [{type:"text",text:"one \($t)"},{type:"text",text:"two \($t)"}])]')"
assert_eq "blocks: the first marker has the note, the second has none" "one $NOTED two $BARE" "$(first "$out" 2 '.[0].content|map(.text)|join(" ")')"
out="$(rows '[call("a"; {command:"x"}), result("a"; [{type:"text",text:"one \($t)"},{type:"image",source:{type:"base64",data:$t}},{type:"text",text:"two \($t)"}])]')"
assert_eq "blocks: no note beside an image, which nobody looked into" "one $BARE" "$(first "$out" 2 '.[0].content[0].text')"
assert_eq "blocks: an image stays as it is" "$TOK" "$(first "$out" 2 '.[0].content[1].source.data')"

out="$(rows '[call("a"; {command:"grep \($t) f; exit 1"}), result("a"; "token=\($t)"), call("b"; {command:"cat f"}), result("b"; "token=\($t)"), result("c"; "token=\($t)")]')"
assert_eq "the model wrote the value itself: replaced, no note" "token=$BARE" "$(first "$out" 2 '.[0].content')"
assert_eq "another call: with the note" "token=$NOTED" "$(first "$out" 4 '.[0].content')"
assert_eq "a call from before the module was loaded: replaced, no note" "token=$BARE" "$(first "$out" 5 '.[0].content')"
assert_eq "what the model wrote stays" "grep $TOK f; exit 1" "$(first "$out" 1 '.[0].input.command')"

# An event comes by "delivery" during a turn and by "prompt" when Claude is idle.
for door in delivery prompt; do
  out="$(rows '[monitor("a"; "tail -f f"; "t1"), event("'$door'"; "t1"), monitor("b"; "tail -f f \($t)"; "t2"), event("'$door'"; "t2"), event("'$door'"; "t3")]')"
  assert_eq "$door, event of a background command: replaced, with the note" "<task-id>t1</task-id> token=$NOTED" "$(first "$out" 3 '.[0].text')"
  assert_eq "$door, event of a command in which the model wrote a secret: no note" "<task-id>t2</task-id> token=$BARE" "$(first "$out" 6 '.[0].text')"
  assert_eq "$door, event of a command that the module did not see: no note" "<task-id>t3</task-id> token=$BARE" "$(first "$out" 7 '.[0].text')"
done

out="$(rows '[row("tool-result"; "tool"; [null, "x", {type:"tool_result",tool_use_id:"a",content:[null, {type:"text",text:$t}]}]), (row("prompt"; "x"; [{type:"text",text:"x"}]) | del(.origin)), row("prompt"; "x"; "x")]')"
assert_eq "a part of an unknown shape does not keep the rest from being cleaned" "[null,\"x\",$BARE]" "$(first "$out" 1 '[.[0],.[1],.[2].content[1].text]|tojson' | sed 's/"\[RED/[RED/; s/token\]"/token]/')"
assert_eq "a row without an origin or a list of parts goes on" '[{"type":"text","text":"x"}] "x"' "$(sed -n 2,3p <<<"$out" | paste -sd ' ' -)"

out="$(rows '[text("prompt"; "composer"), text("delivery"; "composer"), text("attachment"; "engine")]')"
assert_eq "typed, typed during a turn, attached: left alone" "$(printf 'token=%s\ntoken=%s\ntoken=%s' "$TOK" "$TOK" "$TOK")" "$(jq -r '.[0].text' <<<"$out")"

clean="$(jq -nc --arg n "$NOTED" '[{type:"tool_result",tool_use_id:"a",content:("x " + $n)}]')"
out="$(rows "[row(\"tool-result\"; \"tool\"; $clean)]")"
assert_eq "what post-guard has cleaned stays as it is" "$clean" "$(jq -c '[.[]|{type,tool_use_id,content}]' <<<"$out")"

TOK="$(printf -- '-----%s PRIVATE KEY-----\nQUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2\n-----%s PRIVATE KEY-----' BEGIN END)"
out="$(rows '[call("a"; {command:"cat <<E\n\($t)\nE\nexit 1"}), result("a"; $t)]')"
assert_eq "the model wrote a key over several lines: no note" "[REDACTED:Private key block]" "$(first "$out" 2 '.[0].content')"
TOK="ghp_""0123456789abcdefghij0123456789ABCDEF"
# ai-tc has a module of its own that replaces secrets in the same rows. Where it runs in this session and its policy is
# to redact, the row is left to it. An ai-tc that only watches, warns or blocks does not clean a row.
aitc() { jq -nc --argjson at "${2:-9900000}" "
  [\"secrets/anthropic-api-key\",\"secrets/aws-access-key\",\"secrets/github-pat\",\"secrets/openai-api-key\",\"secrets/slack-token\",\"secrets/stripe-live-key\",\"secrets-infra/ssh-private-key\"] as \$ids
  | {\"mod-sessions/s%2F1.json\":{v:1,sessionId:\"s/1\",at:\$at}, \"mod-policy.json\":{version:1,ruleActions:{},categoryActions:{secret:\"redact\",pii:\"warn\"},exceptionRuleIds:[],rules:[\$ids[]|{id:.,category:\"secret\"}]}} | $1"; }
beside() { AITC="$1" rows '[call("a"; {command:"cat f"}), result("a"; "token=\($t)"), event("delivery"; "t9"), event("prompt"; "t9")]'; }
left() { out="$(beside "$2")"; assert_eq "beside ai-tc, $1: a result is left to it" "token=$TOK" "$(first "$out" 2 '.[0].content')"; }
kept() { out="$(beside "$2")"; assert_eq "beside ai-tc, $1: a result is cleaned" "token=$NOTED" "$(first "$out" 2 '.[0].content')"; }
left "set to redact" "$(aitc .)"
assert_eq "beside ai-tc, set to redact: an event during a turn is left to it" "<task-id>t9</task-id> token=$TOK" "$(first "$out" 3 '.[0].text')"
assert_eq "beside ai-tc, set to redact: an event at the prompt, which its module skips, is cleaned" "<task-id>t9</task-id> token=$BARE" "$(first "$out" 4 '.[0].text')"
left "each rule set to redact" "$(aitc '."mod-policy.json" |= (.categoryActions.secret="warn" | .ruleActions=([.rules[]|{(.id):"redact"}]|add))')"
left "no list of rules, so its own are in force" "$(aitc 'del(."mod-policy.json".rules)')"
for a in log warn allow block; do kept "set to $a" "$(aitc '."mod-policy.json".categoryActions.secret="'$a'"')"; done
for id in secrets/{anthropic-api-key,aws-access-key,github-pat,openai-api-key,slack-token,stripe-live-key} secrets-infra/ssh-private-key; do
  kept "only $id set to warn" "$(aitc '."mod-policy.json".ruleActions={"'$id'":"warn"}')"
done
kept "one rule set to block" "$(aitc '."mod-policy.json".ruleActions={"core-pii/x":"block"}')"
kept "something else set to block, which makes its module skip the text" "$(aitc '."mod-policy.json".categoryActions.pii="block"')"
kept "a rule switched off" "$(aitc 'del(."mod-policy.json".rules[2])')"
kept "an exception for a kind of secret" "$(aitc '."mod-policy.json".exceptionRuleIds=["secrets/github-pat"]')"
kept "its module not running" "$(aitc 'del(."mod-sessions/s%2F1.json")')"
kept "its module last seen 15 minutes ago" "$(aitc . 9100000)"
kept "a note from the future" "$(aitc . 10000001)"
kept "a note of another session" "$(aitc '."mod-sessions/s%2F1.json".sessionId="x"')"
kept "a note of another version" "$(aitc '."mod-sessions/s%2F1.json".v=2')"
KIND=directory kept "something that is not a file in its place" "$(aitc .)"
HOMELESS=1 kept "no HOME" "$(aitc .)"
kept "no policy file" "$(aitc 'del(."mod-policy.json")')"
kept "a policy of another version" "$(aitc '."mod-policy.json".version=2')"
kept "a policy that is not JSON" "$(aitc '."mod-policy.json"="{"')"
SIZE=5000000 kept "a policy file that is too large" "$(aitc .)"
assert_eq "without a secret, no file of ai-tc is read" 0 "$(ASKED=1 AITC="$(aitc .)" rows '[call("a"; {command:"x"}), result("a"; "all good")]' | tail -1)"
t_summary

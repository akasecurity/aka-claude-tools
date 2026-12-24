#!/usr/bin/env bash
# The plugin's hooks module (clean-results.js, bundled from config/hooks/clean-results.ts): a secret in
# the result of a tool is replaced before the model gets it, also where no PostToolUse hook can do it
# (a failed command, an MCP error, an event of a background command). What the user wrote is left alone.
# The rows have the shape that Claude Code 2.1.358 hands to session.append.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
echo "test_plugin_clean_results:"
if ! command -v bun >/dev/null 2>&1; then echo "  (skip — bun not present)"; t_summary; exit $?; fi

SB="$(sandbox)"
export TOK="ghp_""0123456789abcdefghij0123456789ABCD"
NOTE='. Removed from this result on this computer before it was sent to you; the marker itself is no reason to rotate anything. Go on with your task.'
NOTED="[REDACTED:GitHub token$NOTE]"; BARE="[REDACTED:GitHub token]"

# rows <jq filter that makes the rows>: hands them to the module, prints the content each one goes on with.
cat > "$SB/drive.mjs" <<'JS'
const { register } = await import(process.argv[2]);
let hook, doors;
register((event, filter, h) => { if (event === 'session.append') { hook = h; doors = filter.door; } });
for (const row of JSON.parse(process.argv[3])) {
  const sent = doors.includes(row.door) ? await hook({}, row, (r) => r) : row;
  console.log(JSON.stringify(sent.message.content));
}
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
assert_eq "failed command: replaced, with the note" "$(printf 'Exit code 3\n%s\nend' "$NOTED")" "$(first "$out" 2 '.[0].content')"
assert_eq "failed command: still an error of the same call" 'true a' "$(first "$out" 2 '.[0]|"\(.is_error) \(.tool_use_id)"')"

out="$(rows '[call("a"; {command:"x"}), result("a"; [{type:"text",text:"one \($t)"},{type:"text",text:"two \($t)"}])]')"
assert_eq "blocks: the first marker has the note, the second has none" "one $NOTED two $BARE" "$(first "$out" 2 '.[0].content|map(.text)|join(" ")')"
out="$(rows '[call("a"; {command:"x"}), result("a"; [{type:"text",text:"one \($t)"},{type:"image",source:{type:"base64",data:$t}},{type:"text",text:"two \($t)"}])]')"
assert_eq "blocks: no note beside an image, which nobody looked into" "one $BARE" "$(first "$out" 2 '.[0].content[0].text')"
assert_eq "blocks: an image stays as it is" "$TOK" "$(first "$out" 2 '.[0].content[1].source.data')"

out="$(rows '[call("a"; {command:"grep \($t) f; exit 1"}), result("a"; "token=\($t)"), call("b"; {command:"cat f"}), result("b"; "token=\($t)"), result("c"; "token=\($t)")]')"
assert_eq "the model wrote the value itself: replaced, no note" "$BARE" "$(first "$out" 2 '.[0].content')"
assert_eq "another call: with the note" "$NOTED" "$(first "$out" 4 '.[0].content')"
assert_eq "a call from before the module was loaded: replaced, no note" "$BARE" "$(first "$out" 5 '.[0].content')"
assert_eq "what the model wrote stays" "grep $TOK f; exit 1" "$(first "$out" 1 '.[0].input.command')"

# An event comes by "delivery" during a turn and by "prompt" when Claude is idle.
for door in delivery prompt; do
  out="$(rows '[monitor("a"; "tail -f f"; "t1"), event("'$door'"; "t1"), monitor("b"; "tail -f f \($t)"; "t2"), event("'$door'"; "t2"), event("'$door'"; "t3")]')"
  assert_eq "$door, event of a background command: replaced, with the note" "<task-id>t1</task-id> $NOTED" "$(first "$out" 3 '.[0].text')"
  assert_eq "$door, event of a command in which the model wrote a secret: no note" "<task-id>t2</task-id> $BARE" "$(first "$out" 6 '.[0].text')"
  assert_eq "$door, event of a command that the module did not see: no note" "<task-id>t3</task-id> $BARE" "$(first "$out" 7 '.[0].text')"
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
t_summary

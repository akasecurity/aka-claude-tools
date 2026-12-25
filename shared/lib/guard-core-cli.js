#!/usr/bin/env bun
// @bun
/*
 * guard-core — vendored from guard-core, MIT, Copyright (c) 2026 William Lin
 *
 * MIT License
 *
 * Copyright (c) 2026 William Lin
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

// src/cli.ts
import { existsSync as existsSync2 } from "fs";
import { isAbsolute as isAbsolute3, join as join5 } from "path";

// src/egress/keywords-refresh.ts
import { spawnSync as spawnSync3 } from "child_process";
import { randomBytes as randomBytes2 } from "crypto";
import { closeSync as closeSync3, mkdirSync, mkdtempSync as mkdtempSync2, openSync as openSync3, readFileSync, renameSync as renameSync2, rmSync as rmSync2, unlinkSync as unlinkSync2, writeFileSync as writeFileSync2 } from "fs";
import { tmpdir as tmpdir2 } from "os";
import { dirname as dirname2, join as join4 } from "path";

// scripts/trufflehog-keywords/corpus_main.go.txt
var corpus_main_go_default = `package main

// Prints the test inputs of every detector in a trufflehog source tree as JSON lines:
//   {"detector": "<dir>", "file": "<path>", "name": "<case>", "registered": true|false, "positive": true|false, "input": "<text>"}
// registered says whether pkg/engine/defaults imports the detector's package, i.e. whether the CLI can run it at all.
// and, for a case whose input could not be evaluated statically, {"detector", "file", "name", "unresolved": "<why>"}.
// Only the standard library is used, so it runs without the trufflehog module's dependencies.
//
// A case is a composite literal inside a test function that calls FromData or FindDetectorMatches, with a string field
// named input/data/text and a field that says whether a result is expected: shouldMatch, or a want*/expected* field
// (not an error field). A want field holding nil, false, 0 or an empty literal marks a negative case; any other value a
// positive one.

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type scope struct {
	parent *scope
	defs   map[string]ast.Expr
}

func (s *scope) lookup(name string) (ast.Expr, bool) {
	for c := s; c != nil; c = c.parent {
		if e, ok := c.defs[name]; ok {
			return e, true
		}
	}
	return nil, false
}

type evaluator struct {
	sc    *scope
	depth int
}

// value is a string or an int64.
func (ev *evaluator) eval(e ast.Expr) (any, error) {
	ev.depth++
	defer func() { ev.depth-- }()
	if ev.depth > 40 {
		return nil, fmt.Errorf("too deep")
	}
	switch x := e.(type) {
	case *ast.BasicLit:
		switch x.Kind {
		case token.STRING:
			return strconv.Unquote(x.Value)
		case token.INT:
			return strconv.ParseInt(x.Value, 0, 64)
		case token.CHAR:
			r, _, _, err := strconv.UnquoteChar(strings.Trim(x.Value, "'"), '\\'')
			return int64(r), err
		}
	case *ast.ParenExpr:
		return ev.eval(x.X)
	case *ast.BinaryExpr:
		l, err := ev.eval(x.X)
		if err != nil {
			return nil, err
		}
		r, err := ev.eval(x.Y)
		if err != nil {
			return nil, err
		}
		ls, lok := l.(string)
		rs, rok := r.(string)
		if x.Op == token.ADD && lok && rok {
			return ls + rs, nil
		}
		li, liok := l.(int64)
		ri, riok := r.(int64)
		if liok && riok {
			switch x.Op {
			case token.ADD:
				return li + ri, nil
			case token.SUB:
				return li - ri, nil
			case token.MUL:
				return li * ri, nil
			}
		}
		return nil, fmt.Errorf("binary %s", x.Op)
	case *ast.Ident:
		if d, ok := ev.sc.lookup(x.Name); ok {
			return ev.eval(d)
		}
		return nil, fmt.Errorf("unknown identifier %s", x.Name)
	case *ast.CallExpr:
		return ev.call(x)
	}
	return nil, fmt.Errorf("expression %T", e)
}

func (ev *evaluator) str(e ast.Expr) (string, error) {
	v, err := ev.eval(e)
	if err != nil {
		return "", err
	}
	if s, ok := v.(string); ok {
		return s, nil
	}
	return "", fmt.Errorf("not a string")
}

func callee(c *ast.CallExpr) string {
	switch f := c.Fun.(type) {
	case *ast.Ident:
		return f.Name
	case *ast.SelectorExpr:
		if p, ok := f.X.(*ast.Ident); ok {
			return p.Name + "." + f.Sel.Name
		}
	case *ast.ArrayType:
		if id, ok := f.Elt.(*ast.Ident); ok && f.Len == nil {
			return "[]" + id.Name
		}
	}
	return ""
}

func (ev *evaluator) call(c *ast.CallExpr) (any, error) {
	name := callee(c)
	switch name {
	case "string", "[]byte":
		if len(c.Args) == 1 {
			return ev.str(c.Args[0])
		}
	case "fmt.Sprintf":
		if len(c.Args) == 0 || c.Ellipsis.IsValid() {
			break
		}
		f, err := ev.str(c.Args[0])
		if err != nil {
			return nil, err
		}
		args := make([]any, 0, len(c.Args)-1)
		for _, a := range c.Args[1:] {
			v, err := ev.eval(a)
			if err != nil {
				return nil, err
			}
			args = append(args, v)
		}
		return fmt.Sprintf(f, args...), nil
	case "strings.Repeat":
		if len(c.Args) == 2 {
			s, err := ev.str(c.Args[0])
			if err != nil {
				return nil, err
			}
			n, err := ev.eval(c.Args[1])
			if err != nil {
				return nil, err
			}
			if k, ok := n.(int64); ok && k >= 0 && k < 100000 {
				return strings.Repeat(s, int(k)), nil
			}
		}
	case "strings.ToUpper", "strings.ToLower", "strings.TrimSpace":
		if len(c.Args) == 1 {
			s, err := ev.str(c.Args[0])
			if err != nil {
				return nil, err
			}
			switch name {
			case "strings.ToUpper":
				return strings.ToUpper(s), nil
			case "strings.ToLower":
				return strings.ToLower(s), nil
			}
			return strings.TrimSpace(s), nil
		}
	case "strings.Join":
		if len(c.Args) == 2 {
			lit, ok := c.Args[0].(*ast.CompositeLit)
			if !ok {
				break
			}
			sep, err := ev.str(c.Args[1])
			if err != nil {
				return nil, err
			}
			parts := make([]string, 0, len(lit.Elts))
			for _, el := range lit.Elts {
				s, err := ev.str(el)
				if err != nil {
					return nil, err
				}
				parts = append(parts, s)
			}
			return strings.Join(parts, sep), nil
		}
	}
	return nil, fmt.Errorf("call %s", name)
}

// declare records the single-name definitions of a declaration or assignment in a scope.
func declare(sc *scope, n ast.Node) {
	switch x := n.(type) {
	case *ast.GenDecl:
		for _, sp := range x.Specs {
			if vs, ok := sp.(*ast.ValueSpec); ok {
				for i, id := range vs.Names {
					if i < len(vs.Values) {
						sc.defs[id.Name] = vs.Values[i]
					}
				}
			}
		}
	case *ast.AssignStmt:
		if len(x.Lhs) == len(x.Rhs) {
			for i, l := range x.Lhs {
				if id, ok := l.(*ast.Ident); ok {
					sc.defs[id.Name] = x.Rhs[i]
				}
			}
		}
	}
}

var inputKeys = map[string]bool{"input": true, "data": true, "text": true}

func isWantKey(k string) bool {
	lk := strings.ToLower(k)
	if strings.Contains(lk, "err") {
		return false
	}
	return strings.HasPrefix(lk, "want") || strings.HasPrefix(lk, "expected")
}

// emptyWant reports whether a want value means "no result".
func emptyWant(e ast.Expr) bool {
	switch x := e.(type) {
	case *ast.Ident:
		return x.Name == "nil" || x.Name == "false"
	case *ast.BasicLit:
		return x.Value == "0" || x.Value == \`""\` || x.Value == "\`\`"
	case *ast.CompositeLit:
		return len(x.Elts) == 0
	case *ast.CallExpr:
		// make([]T, 0)
		if id, ok := x.Fun.(*ast.Ident); ok && id.Name == "make" && len(x.Args) == 2 {
			if b, ok := x.Args[1].(*ast.BasicLit); ok && b.Value == "0" {
				return true
			}
		}
	}
	return false
}

type record struct {
	Detector   string \`json:"detector"\`
	File       string \`json:"file"\`
	Name       string \`json:"name"\`
	Registered bool   \`json:"registered"\`
	Positive   *bool  \`json:"positive,omitempty"\`
	Input      string \`json:"input,omitempty"\`
	Unresolved string \`json:"unresolved,omitempty"\`
}

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: corpus_main <trufflehog-tree>")
		os.Exit(2)
	}
	root := filepath.Join(os.Args[1], "pkg", "detectors")
	enc := json.NewEncoder(os.Stdout)
	registered := map[string]bool{}
	const prefix = "github.com/trufflesecurity/trufflehog/v3/pkg/detectors/"
	defaults, err := parser.ParseFile(token.NewFileSet(), filepath.Join(os.Args[1], "pkg", "engine", "defaults", "defaults.go"), nil, parser.ImportsOnly)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	for _, imp := range defaults.Imports {
		path, _ := strconv.Unquote(imp.Path.Value)
		if strings.HasPrefix(path, prefix) {
			registered[strings.TrimPrefix(path, prefix)] = true
		}
	}
	if len(registered) == 0 {
		fmt.Fprintln(os.Stderr, "no detector imports in pkg/engine/defaults/defaults.go")
		os.Exit(1)
	}
	pkgs := map[string][]string{}
	err = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.IsDir() && strings.HasSuffix(p, ".go") {
			pkgs[filepath.Dir(p)] = append(pkgs[filepath.Dir(p)], p)
		}
		return nil
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	for dir, files := range pkgs {
		if dir == root {
			continue
		}
		detector, _ := filepath.Rel(root, dir)
		detector = filepath.ToSlash(detector)
		fset := token.NewFileSet()
		pkgScope := &scope{defs: map[string]ast.Expr{}}
		var tests []*ast.File
		var testNames []string
		for _, f := range files {
			if strings.HasSuffix(f, "_integration_test.go") {
				continue
			}
			af, err := parser.ParseFile(fset, f, nil, 0)
			if err != nil {
				rel, _ := filepath.Rel(os.Args[1], f)
				if err := enc.Encode(record{Detector: detector, File: rel, Registered: registered[detector], Unresolved: "parse: " + err.Error()}); err != nil {
					os.Exit(1)
				}
				continue
			}
			for _, decl := range af.Decls {
				if gd, ok := decl.(*ast.GenDecl); ok && (gd.Tok == token.CONST || gd.Tok == token.VAR) {
					declare(pkgScope, gd)
				}
			}
			if strings.HasSuffix(f, "_test.go") {
				tests = append(tests, af)
				testNames = append(testNames, f)
			}
		}
		for i, af := range tests {
			rel, _ := filepath.Rel(os.Args[1], testNames[i])
			for _, decl := range af.Decls {
				fn, ok := decl.(*ast.FuncDecl)
				if !ok || fn.Body == nil || !strings.HasPrefix(fn.Name.Name, "Test") {
					continue
				}
				scans := false
				ast.Inspect(fn.Body, func(n ast.Node) bool {
					if sel, ok := n.(*ast.SelectorExpr); ok && (sel.Sel.Name == "FromData" || sel.Sel.Name == "FindDetectorMatches") {
						scans = true
					}
					return !scans
				})
				if !scans {
					continue
				}
				local := &scope{parent: pkgScope, defs: map[string]ast.Expr{}}
				ast.Inspect(fn.Body, func(n ast.Node) bool {
					switch n.(type) {
					case *ast.AssignStmt, *ast.GenDecl:
						declare(local, n)
					}
					return true
				})
				ev := &evaluator{sc: local}
				ast.Inspect(fn.Body, func(n ast.Node) bool {
					lit, ok := n.(*ast.CompositeLit)
					if !ok {
						return true
					}
					var input, want, should, name ast.Expr
					for _, el := range lit.Elts {
						kv, ok := el.(*ast.KeyValueExpr)
						if !ok {
							continue
						}
						k, ok := kv.Key.(*ast.Ident)
						if !ok {
							continue
						}
						switch {
						case inputKeys[strings.ToLower(k.Name)]:
							input = kv.Value
						case k.Name == "shouldMatch":
							should = kv.Value
						case k.Name == "name":
							name = kv.Value
						case isWantKey(k.Name) && want == nil:
							want = kv.Value
						}
					}
					if input == nil || (want == nil && should == nil) {
						return true
					}
					var positive bool
					if should != nil {
						id, ok := should.(*ast.Ident)
						positive = ok && id.Name == "true"
					} else {
						positive = !emptyWant(want)
					}
					rec := record{Detector: detector, File: rel, Registered: registered[detector]}
					if name != nil {
						rec.Name, _ = ev.str(name)
					}
					s, err := ev.str(input)
					if err != nil {
						rec.Unresolved = err.Error()
					} else {
						rec.Positive = &positive
						rec.Input = s
					}
					if err := enc.Encode(rec); err != nil {
						fmt.Fprintln(os.Stderr, err)
						os.Exit(1)
					}
					return true
				})
			}
		}
	}
}
`;

// scripts/trufflehog-keywords/main.go.txt
var main_go_default = `// keywordDumpSource in src/egress/keywords-refresh.ts fills in the two marked lines for the release at hand.
package main

import (
	"encoding/json"
	"fmt"
	"os"

	"github.com/trufflesecurity/trufflehog/v3/pkg/detectors"
	"github.com/trufflesecurity/trufflehog/v3/pkg/engine/defaults"
	//IMPORT
)

func main() {
	//FLAGS
	out := map[string][]string{}
	for _, d := range defaults.DefaultDetectors() {
		name := fmt.Sprintf("%T", d)
		if v, ok := d.(detectors.Versioner); ok {
			name = fmt.Sprintf("%s@v%d", name, v.Version())
		}
		out[name] = append(out[name], d.Keywords()...)
	}
	json.NewEncoder(os.Stdout).Encode(out)
}
`;

// src/egress/corpus-check.ts
import { spawnSync } from "child_process";
import { copyFileSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { fileURLToPath } from "url";

// src/egress/prefilter-refinements.ts
var REFINED_KEYWORDS = {
  "https://": /https?:\/\/\S{0,60}:\S{3,60}@/i,
  "http://": /https?:\/\/\S{0,60}:\S{3,60}@/i,
  github: /github(?:_?(?:token|secret|key|api|pat))?[\s\S]{0,40}?(?:[0-9a-f]{40}|-----BEGIN RSA PRIVATE KEY-----)/iu,
  gh: /gh_?(?:token|secret|key|api|pat)[\s\S]{0,40}?[0-9a-f]{40}/iu,
  npm: /[0-9Aa-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/,
  dm: /vf\.(?:(?:dm|ws)\.)?[a-f0-9]{24}\.[a-z0-9]{16}/i,
  vf: /vf\.(?:(?:dm|ws)\.)?[a-f0-9]{24}\.[a-z0-9]{16}/i,
  sid: /AC[0-9a-f]{32}/,
  "-us": /[0-9a-f]{32}-us[0-9]{1,2}/,
  "st.": /st\.[0-9a-f]{8}-[0-9a-f]{4}-/,
  rev: /[0-9a-zA-Z/+]{27}=/,
  close: /api_[a-z0-9A-Z.]{45}/,
  checkout: /sk_(?:test_)?[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-/,
  box: /[0-9a-zA-Z]{32}/,
  wit: /[A-Z0-9]{32}/,
  live_: /(?:live|test)_[a-f0-9]{35}/,
  test_: /(?:live|test)_[a-f0-9]{35}/,
  tly: /[0-9A-Za-z]{60}/,
  re_: /re_[1-9A-HJ-NP-Za-km-z]{8}_[1-9A-HJ-NP-Za-km-z]{24}/,
  vault: /hvs\.[A-Za-z0-9_-]{90,120}|s\.[A-Za-z0-9_-]{18,40}/,
  harness: /pat\.[A-Za-z0-9_]{22}\.[0-9a-f]{24}\.[A-Za-z0-9]{20}/
};

// src/egress/trufflehog-keywords.generated.ts
var TRUFFLEHOG_KEYWORDS_VERSION = "3.101.0";
var TRUFFLEHOG_KEYWORDS = [
  '"auths"',
  "-nrma",
  "-us",
  ".apps.googleusercontent.com",
  ".atlasv1.",
  ".azconfig.io",
  ".azure-api.net",
  ".azurecr.io",
  ".batch.azure.com",
  ".blob.core.windows.net",
  ".documents.azure.com",
  ".fibery.io",
  ".management.azure-api.net",
  ".okta",
  ".onmicrosoft.com",
  ".openai.azure.com",
  ".scm.azure-api.net",
  ".table.cosmos.azure.com",
  "0.a",
  "1.a",
  "1000.",
  "3mvg9",
  "5aep861",
  "8x8",
  "@apiconnector.com",
  "\\\"auths\\",
  "_mmk",
  "_secret_",
  "abia",
  "abuseipdb",
  "abyssale",
  "acca",
  "accessid",
  "accesskey",
  "account-",
  "account-key",
  "account-name",
  "account.key",
  "account.name",
  "account_key",
  "account_name",
  "accountkey",
  "accountname",
  "accuweather",
  "adzuna",
  "aeroworkflow",
  "agora",
  "aha.io",
  "aio_",
  "airbrake",
  "airship",
  "airtable",
  "airvisual",
  "aiven",
  "aizasy",
  "ak_",
  "ak_live_",
  "akcp",
  "akia",
  "alchemy",
  "alcht_",
  "alegra",
  "aletheiaapi",
  "algolia",
  "alienvault",
  "allsports",
  "amadeus",
  "ambee",
  "amplitude",
  "amqp",
  "anypoint",
  "apacta",
  "api-",
  "api2cart",
  "api_org_",
  "apideck",
  "apiflash",
  "apifonica",
  "apify",
  "apilayer",
  "apimatic",
  "apimetrics",
  "apitemplate",
  "appcues",
  "appfollow",
  "appointedd",
  "appsynergy",
  "apptivo",
  "artifactory",
  "artsy",
  "asana",
  "asia",
  "assemblyai",
  "atbb",
  "atctt3xffg",
  "atera",
  "atlassian",
  "audd",
  "auth0",
  "autodesk",
  "autoklose",
  "autopilot",
  "avaza",
  "aviationstack",
  "axonaut",
  "aylien",
  "ayrshare",
  "az",
  "azure",
  "b10_",
  "bannerbear",
  "baremetrics",
  "baseten",
  "bb_ma_",
  "bb_pr_",
  "bbdc-",
  "bbff-",
  "beamer",
  "beebole",
  "begin ec",
  "besttime",
  "betterstack",
  "billomat",
  "bitbar",
  "bitbucket",
  "bitcoinaverage",
  "bitfinex",
  "bitly",
  "bitmex",
  "bkua_",
  "blazemeter",
  "blitapp",
  "blogger",
  "bombbomb",
  "boostnote",
  "borgbase",
  "box",
  "braintree",
  "braintrust",
  "brandfetch",
  "browserstack",
  "browshot",
  "bscscan",
  "buddyns",
  "budibase",
  "bugherd",
  "bugsnag",
  "buildkite",
  "bulbul",
  "bulksms",
  "buttercms",
  "caflou",
  "calendarific",
  "calendly",
  "calorieninja",
  "campayn",
  "canny",
  "capsulecrm",
  "captaindata",
  "carboninterface",
  "cashboard",
  "caspio",
  "ccipat_",
  "censys",
  "centralstationcrm",
  "cex.io",
  "cexio",
  "cfat_",
  "cfk_",
  "cfpat-",
  "cfut_",
  "chartmogul",
  "chatbot",
  "chatfuel",
  "checio",
  "checklyhq",
  "checkout",
  "checkvist",
  "cicero",
  "circle",
  "clarifai",
  "clearbit",
  "cli_",
  "clickhelp.co",
  "clicksendsms",
  "clickup",
  "cliengo",
  "clientary",
  "clinchpad",
  "clockify",
  "clockworksms",
  "close",
  "cloudconvert",
  "cloudelements",
  "cloudflare",
  "cloudimage",
  "cloudinary",
  "cloudmersive",
  "cloudplan",
  "cloudsmith",
  "cloverly",
  "cloze",
  "clustdoc",
  "cmvmdgtu",
  "coda",
  "codacy",
  "codeclimate",
  "codemagic",
  "codequiry",
  "coinapi",
  "coinlayer",
  "coinlib",
  "collect2",
  "column",
  "commercejs",
  "commodities",
  "companyhub",
  "confluence",
  "confluent",
  "conversiontools",
  "convertapi",
  "convertkit",
  "convier",
  "copper",
  "core.windows.net",
  "couchbase://",
  "couchbases://",
  "countrylayer",
  "courier",
  "coveralls",
  "craftmypdf",
  "crowdin",
  "cryptocompare",
  "currencycloud",
  "currencyfreaks",
  "currencylayer",
  "currencyscoop",
  "currentsapi",
  "customerguru",
  "customerio",
  "d7network",
  "da2-",
  "dandelion",
  "dapi",
  "dareboost",
  "data source",
  "data.gov",
  "database",
  "databox",
  "databricks",
  "datadog",
  "dckr_oat_",
  "dckr_pat_",
  "ddog-gov",
  "ddp_",
  "ddw_",
  "deepai",
  "deepgram",
  "deepseek",
  "defaultendpointsprotocol=http",
  "delighted",
  "demio",
  "deputy",
  "detectify",
  "detectlanguage",
  "dfuse",
  "diffbot",
  "diggernaut",
  "digitalocean",
  "discord",
  "disqus",
  "ditto",
  "dm",
  "dnscheck",
  "docker",
  "docparser",
  "docsearch",
  "documo",
  "docusign",
  "doo_v1_",
  "dop_v1_",
  "dor_v1_",
  "dovico",
  "dp.audit.",
  "dp.ct.",
  "dp.pt.",
  "dp.sa.",
  "dp.scim.",
  "dp.st",
  "dronahq",
  "droneci",
  "dropbox",
  "duffel_live_",
  "duffel_test_",
  "duosecurity",
  "duply",
  "dwolla",
  "dynalist",
  "dyspatch",
  "eaaa",
  "eagleeyenetworks",
  "easy-insight",
  "easyinsight",
  "ecostruxureit",
  "edamam",
  "edenai",
  "elasticemail",
  "elevenlabs",
  "enablex",
  "endpointsuffix",
  "endr+",
  "enigma",
  "entra",
  "environment.api.powerplatform.com",
  "envoy",
  "eraser",
  "etherscan",
  "ethplorer",
  "eu_live_",
  "eu_test_",
  "eventbrite",
  "everhour",
  "ewogic",
  "ewoid",
  "exchange-rate",
  "exchangerate",
  "exchangerates",
  "exportsdk",
  "extractorapi",
  "eyj",
  "eyj0exaioijkv1qilcjhbgcioijsuzi1nij9",
  "facebook",
  "faceplusplus",
  "fastforex",
  "fastly",
  "feedier",
  "fetchrss",
  "ffffnral",
  "figma",
  "figp_",
  "fileio",
  "finage",
  "financialmodelingprep",
  "findl",
  "finnhub",
  "fio-u-",
  "fixer",
  "flat",
  "fleetbase",
  "flickr",
  "flightapi",
  "flightstats",
  "float",
  "flowflu",
  "flwseck-",
  "flyv1",
  "fmfw",
  "formbucket",
  "formcraft",
  "formio",
  "formsite",
  "foursquare",
  "freshbooks",
  "freshdesk",
  "freshworks",
  "front",
  "ftp://",
  "fulcrum",
  "fullstory",
  "fw_",
  "fxmarket",
  "gb_api_",
  "geckoboard",
  "gengo",
  "geoapify",
  "geocod",
  "geocode",
  "geocodify",
  "geoip",
  "getgeoapi",
  "getgist",
  "getresponse",
  "getsandbox",
  "gh",
  "gho_",
  "ghp_",
  "ghr_",
  "ghs_",
  "ghu_",
  "github",
  "github_pat_",
  "gitlab",
  "gitter",
  "glassnode",
  "glc_eyj",
  "gloas-",
  "glpat-",
  "glsa_",
  "gocanvas",
  "gocardless",
  "godaddy",
  "goodday",
  "graphcms",
  "graphhopper",
  "groovehq",
  "gsk_",
  "gtmetrix",
  "guardianapi",
  "gumroad",
  "gyazo",
  "hapi_key",
  "hapikey",
  "happyscribe",
  "harness",
  "harvest",
  "hashicorp",
  "hasura",
  "hellosign",
  "helpcrunch",
  "helpscout",
  "hereapi",
  "heroku",
  "hf_",
  "hiveage",
  "holidayapi",
  "holistic",
  "honeycomb",
  "hooks.slack.com",
  "host.io",
  "hrku-aa",
  "html2pdf",
  "http://",
  "https://",
  "https://discord.com/api/webhooks/",
  "hubapi",
  "hubspot",
  "humanity",
  "humio",
  "hunter",
  "hvb.",
  "hvs.",
  "hybiscus",
  "hypertrack",
  "iconfinder",
  "iexapis",
  "iexcloud",
  "imagekit",
  "imagga",
  "impala",
  "infura",
  "insightly",
  "instabot",
  "instamojo",
  "intercom",
  "interseller",
  "intrinio",
  "invoiceocean",
  "ip2location",
  "ipapi",
  "ipgeolocation",
  "ipifi",
  "ipinfo",
  "ipinfodb",
  "ipquality",
  "ipstack",
  "jdbc",
  "jfrog.io",
  "jira",
  "jotform",
  "jumpcloud",
  "jupiterone",
  "juro",
  "k_live",
  "kanban",
  "kanbantool",
  "karmacrm",
  "keen",
  "key-",
  "kickbox",
  "klipfolio",
  "knapsackpro",
  "kontent",
  "kpat_",
  "kraken",
  "kucoin",
  "kylas",
  "ladesk",
  "languagelayer",
  "lark",
  "larksuite",
  "ldap://",
  "ldaps://",
  "leadfeeder",
  "lemlist",
  "lemonsqueezy",
  "lendflow",
  "lessannoyingcrm",
  "lexigram",
  "lin_api_",
  "linenotify",
  "linkpreview",
  "live_",
  "liveagent",
  "livestorm",
  "loadmill",
  "locationiq",
  "loggly",
  "login.microsoftonline.com",
  "loginradius",
  "logscale",
  "logz",
  "lokalise",
  "loops_ak_",
  "loyverse",
  "lsv2_pt_",
  "lsv2_sk_",
  "ltai",
  "lunchmoney",
  "luno",
  "madkudu",
  "magicbell",
  "mailboxlayer",
  "mailerlite",
  "mailgun",
  "mailjet",
  "mailmodo",
  "mailsac",
  "mandrill",
  "mapbox",
  "mapquest",
  "marketstack",
  "master-",
  "mattermost",
  "mavenlink",
  "maxmind",
  "meaningcloud",
  "mediastack",
  "meistertask",
  "meraki",
  "mesibo",
  "messagebird",
  "meta-api",
  "metaapi",
  "metabase",
  "metrilo",
  "mindmeister",
  "miro",
  "mite",
  "mixmax",
  "mockaroo",
  "moderation",
  "monday",
  "mongodb",
  "monkeylearn",
  "moonclerk",
  "moosend",
  "moralis",
  "mrticktock",
  "msal",
  "mux",
  "myintervals",
  "myshopify.com",
  "netcore",
  "nethunt",
  "netlify",
  "netsuite",
  "network address=",
  "neutrinoapi",
  "newrelic",
  "newsapi",
  "newscatcher",
  "nexmo",
  "nftport",
  "ngc",
  "ngrok",
  "nicereply",
  "nightfall",
  "nimble",
  "noticeable",
  "notion",
  "nozbe",
  "nozbeteams",
  "npm",
  "npm_",
  "nrak-",
  "nrbr-",
  "nrii-",
  "nriq-",
  "nuget",
  "numverify",
  "nutritionix",
  "nvapi-",
  "nylas",
  "oanda",
  "octopus",
  "omnisend",
  "onedesk",
  "onelogin",
  "onepagecrm",
  "onesignal",
  "onfleet",
  "online.tableau.com",
  "oopspam",
  "opencagedata",
  "openuv",
  "openvpn",
  "openweather",
  "opsgenie",
  "optimizely",
  "overloop",
  "owlbot",
  "packagecloud",
  "pager_duty",
  "pagerduty",
  "pandadoc",
  "pandascore",
  "paperform",
  "paralleldots",
  "parsehub",
  "parsers",
  "parseur",
  "partnerstack",
  "pastebin",
  "pat-eu1-",
  "pat-na1-",
  "paydirtapp",
  "paymoapp",
  "paymongo",
  "paypal",
  "paystack",
  "pcsk_",
  "pd-",
  "pd_",
  "pdflayer",
  "pdfshift",
  "peopledatalabs",
  "pepipost",
  "percy",
  "pgar_",
  "photoroom",
  "phrase",
  "phx_",
  "pinata",
  "pipedream",
  "pipedrive",
  "pivotal",
  "pixabay",
  "pk-lf-",
  "pk_",
  "plaid",
  "planview",
  "planviewleankit",
  "planyo",
  "plivo",
  "pmak-",
  "pno_sk_",
  "pno_sp_",
  "pnu_",
  "podio",
  "pollsapi",
  "poloniex",
  "polygon",
  "portainer",
  "portainertoken",
  "positionstack",
  "postageapp",
  "postbacks",
  "postgres",
  "postmark",
  "powrbot",
  "privacy",
  "private key",
  "prodpad",
  "prospectcrm",
  "protocols",
  "provider_x509",
  "proxycrawl",
  "pscale_pw_",
  "pscale_tkn_",
  "pul-",
  "purestake",
  "pushbullet",
  "pusher",
  "pypi-ageichlwas5vcmccj",
  "pyxis",
  "qase",
  "qualaroo",
  "qubole",
  "q~",
  "r8_",
  "railway",
  "ramp_",
  "rapidapi",
  "rawg",
  "rdme_",
  "re_",
  "reachmail",
  "reallysimplesystems",
  "rebrandly",
  "redhat",
  "redis",
  "refiner",
  "rentman",
  "repairshopr",
  "replicate",
  "replyio",
  "requestfinance",
  "restpack",
  "rev",
  "revampcrm",
  "rh-api-",
  "ringcentral",
  "ritekit",
  "roaring",
  "rocketreach",
  "ronin",
  "rootly_",
  "route4me",
  "rownd",
  "rubygems",
  "runrunit",
  "runscope",
  "rzp_live_",
  "s-s4t2af-",
  "s-s4t2ud-",
  "salad_cloud_",
  "salesblink",
  "salescookie",
  "salesflare",
  "salesforce",
  "salesmate",
  "sanity",
  "satismeter",
  "saucelabs",
  "sbp_",
  "scaleway",
  "scalr",
  "scrapeowl",
  "scraperapi",
  "scraperbox",
  "scrapestack",
  "scrapfly",
  "scraping bee",
  "scraping-bee",
  "scraping_bee",
  "scrapingant",
  "scrapingbee",
  "screenshotapi",
  "screenshotlayer",
  "scrutinizer",
  "sdk-",
  "secret_",
  "security trails",
  "securitytrails",
  "segment",
  "selectpdf",
  "semaphore.co",
  "sendbird",
  "sentry",
  "serphouse",
  "serpstack",
  "server=",
  "sg.",
  "sgp_",
  "sheety",
  "sherpadesk",
  "shipday",
  "shippo_live_",
  "shippo_test_",
  "shltm_",
  "shodan",
  "shortcut",
  "shotstack",
  "shpat_",
  "shppa_",
  "shpss_",
  "shutterstock",
  "sid",
  "signable",
  "signalwire",
  "signaturit",
  "signupgenius",
  "sigopt",
  "simfin",
  "simplesat",
  "simplynoted",
  "simvoly",
  "sinch",
  "sirv",
  "siteleaf",
  "sk-admin-",
  "sk-ant-admin01",
  "sk-ant-api03",
  "sk-lf-",
  "sk-or-v1-",
  "sk_10x3",
  "sk_1x1",
  "sk_1x3",
  "sk_2x1",
  "sk_2x2",
  "sk_3x3",
  "sk_5x3",
  "sk_test_10x3",
  "sk_test_1x1",
  "sk_test_1x3",
  "sk_test_2x1",
  "sk_test_2x2",
  "sk_test_3x3",
  "sk_test_5x3",
  "skrapp",
  "skybiometry",
  "sl.",
  "slk_",
  "smartsheet",
  "smartystreets",
  "smooch",
  "snipcart",
  "snowflake",
  "sntrys_eyj",
  "sntryu",
  "snyk",
  "solarwinds",
  "sonar",
  "spark",
  "spat_",
  "speechtext",
  "splunk",
  "spoonacular",
  "sportsmonk",
  "spu-",
  "sq0i",
  "sqa_",
  "sqco_",
  "sql",
  "sqp_",
  "squ_",
  "squarespace",
  "sslmate",
  "st.",
  "statuscake",
  "statuspage",
  "statuspal",
  "stitchdata",
  "stockdata",
  "storage-account",
  "storage.account",
  "storage_account",
  "storageaccount",
  "storecove",
  "stormboard",
  "stormglass",
  "storyblok",
  "storychief",
  "strava",
  "streak",
  "stripo",
  "stytch",
  "sub-c-",
  "sugester",
  "sumo",
  "supernotes",
  "surveyanyplace",
  "surveybot",
  "surveysparrow",
  "survicate",
  "svl_secret_",
  "swell",
  "swiftype",
  "t3blbkfj",
  "tableau",
  "tallyfy",
  "tatum",
  "taxjar",
  "teamgate",
  "teamwork",
  "teamworkcrm",
  "teamworkdesk",
  "teamworkspaces",
  "technicalanalysisapi",
  "tefter",
  "telegram",
  "teletype",
  "telnyx",
  "test_",
  "testingbot",
  "textanywhere",
  "textmagic",
  "tfp_",
  "tgram",
  "the-odds-api",
  "theoddsapi",
  "thinkific",
  "thog",
  "thousandeyes",
  "ticketmaster",
  "tickettailor",
  "tiingo",
  "timecamp",
  "timezoneapi",
  "tines.com",
  "tly",
  "tmetric",
  "todoist",
  "tokeet",
  "tomorrow",
  "tomtom",
  "tradier",
  "transferwise",
  "travelpayouts",
  "travis",
  "trello",
  "tskey-",
  "tskey-api-",
  "tskey-oauth-",
  "twelvedata",
  "twilio",
  "twist",
  "twitch",
  "twitter",
  "tyntec",
  "typeform",
  "typetalk",
  "uclassify",
  "unify",
  "unkeyv1",
  "unplu",
  "unsplash",
  "upcdatabase",
  "uplead",
  "uploadcare",
  "uptimerobot",
  "upwave",
  "urlscan",
  "user.com",
  "userflow",
  "userstack",
  "vagrant",
  "vatlayer",
  "vault",
  "vbout",
  "vercel",
  "verifier",
  "verimail",
  "veriphone",
  "versioneye",
  "vf",
  "viewneo",
  "virustotal",
  "visualcrossing",
  "voicegain",
  "voodoosms",
  "vouchery",
  "vpnapi",
  "vultr",
  "vyte",
  "walkscore",
  "wandb",
  "wandb_v1_",
  "weatherbit",
  "weatherstack",
  "web3",
  "webex",
  "webflow",
  "webhook.office.com",
  "webscraper",
  "webscraping",
  "websitepulse",
  "whoxy",
  "wiki",
  "wistia",
  "wit",
  "wiz",
  "worksnaps",
  "workstack",
  "worldcoinindex",
  "worldweather",
  "wrike",
  "x-recharge-access-token",
  "xai-",
  "xi-api-key",
  "xi_api_key",
  "xkeysib",
  "xoxa-",
  "xoxb-",
  "xoxp-",
  "xoxr-",
  "ya29.",
  "yandex",
  "yelp",
  "youneedabudget",
  "yousign",
  "youtube",
  "zendesk",
  "zenkit",
  "zenrows",
  "zenscrape",
  "zenserp",
  "zeplin",
  "zerobounce",
  "zerotier",
  "zipapi",
  "zipbooks",
  "zipcodeapi",
  "zipcodebase",
  "zonka",
  "zulip"
];
var REFINED_KEYWORD_OWNERS = { "-us": ["mailchimp.Scanner"], box: ["box.Scanner", "boxoauth.Scanner"], checkout: ["checkout.Scanner"], close: ["closecrm.Scanner"], dm: ["voiceflow.Scanner"], gh: ["github.Scanner@v1"], github: ["github.Scanner@v1", "github_oauth2.Scanner", "githubapp.Scanner"], harness: ["harness.Scanner"], "http://": ["uri.Scanner"], "https://": ["uri.Scanner"], live_: ["lob.Scanner"], npm: ["npmtoken.Scanner@v1"], re_: ["resend.Scanner"], rev: ["rev.Scanner"], sid: ["twilio.Scanner"], "st.": ["infisical.Scanner"], test_: ["lob.Scanner"], tly: ["tly.Scanner"], vault: ["hashicorpvaulttoken.Scanner"], vf: ["voiceflow.Scanner"], wit: ["wit.Scanner"] };

// src/egress/prefilter.ts
var lowerAscii = (s) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
var escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
var SHIPPED_KEYWORDS = {
  version: TRUFFLEHOG_KEYWORDS_VERSION,
  keywords: TRUFFLEHOG_KEYWORDS,
  refinedOwners: REFINED_KEYWORD_OWNERS
};
var matchers = new WeakMap;
var sameOwners = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((o, i) => o === b[i]);
var anyOf = (words, flags) => new RegExp(words.length ? words.map(escapeRe).join("|") : "(?!)", flags);
function matcherFor(list) {
  let m = matchers.get(list);
  if (m)
    return m;
  const own = (o, k) => !!o && Object.hasOwn(o, k);
  const weak = list.keywords.filter((k) => own(REFINED_KEYWORDS, k) && own(list.refinedOwners, k) && own(REFINED_KEYWORD_OWNERS, k) && sameOwners(list.refinedOwners[k], REFINED_KEYWORD_OWNERS[k]));
  const weakSet = new Set(weak);
  let strong;
  try {
    strong = anyOf(list.keywords.filter((k) => !weakSet.has(k)));
  } catch {
    strong = /[\s\S]/;
  }
  m = { strong, weak };
  matchers.set(list, m);
  return m;
}
var ESCAPE_OR_UTF16 = /\\u|\\x\{|u\+|&#|%u|&[a-z][a-z0-9]*;|\\[0-9a-f]{1,6}(?:\s|\\|$)|\0/i;
var HTML_GATE = /<[a-z][a-z0-9]*(?::[a-z][a-z0-9]*)?[\s>/]|&lt;[a-z]/i;
var B64_RUN = /[A-Za-z0-9+/\-_=]{21,}/g;
var STD_B64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
var RAW_URL_B64 = /^[A-Za-z0-9\-_]*$/;
var END_CHARS = /^[+/\-_=]+/;
function decodesToAscii(candidate) {
  const attempts = [["base64", STD_B64]];
  if (RAW_URL_B64.test(candidate) && candidate.length % 4 !== 1)
    attempts.push(["base64url", RAW_URL_B64]);
  for (const [encoding, valid] of attempts) {
    if (!valid.test(candidate))
      continue;
    const bytes = Buffer.from(candidate, encoding);
    if (bytes.length > 0 && bytes.every((b) => b < 128))
      return true;
  }
  return false;
}
function base64Decodes(text) {
  for (const run of text.match(B64_RUN) ?? []) {
    const trimmed = run.replace(END_CHARS, "");
    const body = trimmed.replace(/[+/\-_=]+$/, "");
    const inner = body.indexOf("=");
    const candidate = inner === -1 ? trimmed : trimmed.slice(inner + 1);
    if (decodesToAscii(candidate))
      return true;
  }
  return false;
}
function hasKeyword(text, list) {
  const { strong, weak } = matcherFor(list);
  const lower = lowerAscii(text);
  if (strong.test(lower))
    return true;
  return weak.some((k) => lower.includes(k) && REFINED_KEYWORDS[k].test(text));
}
var MAX_SKIPPABLE_BYTES = 8000;
function mayContainSecret(text, list = SHIPPED_KEYWORDS) {
  if (Buffer.byteLength(text) > MAX_SKIPPABLE_BYTES)
    return true;
  if (ESCAPE_OR_UTF16.test(text) || HTML_GATE.test(text) || base64Decodes(text))
    return true;
  return hasKeyword(text, list);
}
function createPrefilter(keywords, refinedOwners) {
  const list = { version: "custom", keywords, ...refinedOwners ? { refinedOwners } : {} };
  return (text) => mayContainSecret(text, list);
}

// src/egress/corpus-check.ts
var DEFAULT_EXTRACTOR = fileURLToPath(new URL("../../scripts/trufflehog-keywords/corpus_main.go.txt", import.meta.url));
function extractCorpus(sourceTree, opts = {}) {
  const work = mkdtempSync(join(tmpdir(), "gc-corpus-extract-"));
  try {
    copyFileSync(opts.extractor ?? DEFAULT_EXTRACTOR, join(work, "main.go"));
    const r = spawnSync(opts.go ?? "go", ["run", "main.go", sourceTree], { cwd: work, encoding: "utf-8", maxBuffer: 1 << 28 });
    if (r.error)
      throw r.error;
    if (r.status !== 0)
      throw new Error(`corpus extractor: exit ${r.status}: ${r.stderr}`);
    const cases = [];
    let unresolved = 0;
    for (const line of r.stdout.split(`
`)) {
      if (!line)
        continue;
      const rec = JSON.parse(line);
      if (rec.unresolved !== undefined || typeof rec.positive !== "boolean")
        unresolved++;
      else
        cases.push({ detector: rec.detector, file: rec.file, name: rec.name ?? "", registered: rec.registered === true, positive: rec.positive, input: rec.input ?? "" });
    }
    if (cases.length === 0)
      throw new Error(`corpus extractor found no test cases under ${sourceTree}`);
    return { cases, unresolved };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
function findMisses(cases, mayContainSecret) {
  return cases.filter((c) => c.positive && c.registered && !mayContainSecret(c.input));
}
function replayClean(texts, binary, opts = {}) {
  const limit = opts.batchBytes ?? 200000;
  const groups = [];
  let cur = [];
  let size = 0;
  texts.forEach((t, i) => {
    if (cur.length && size + t.length > limit) {
      groups.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(i);
    size += t.length + 2;
  });
  if (cur.length)
    groups.push(cur);
  const findings = [];
  for (const group of groups) {
    const r = spawnSync(binary, ["stdin", "--json", "--no-update", "--no-verification"], { input: group.map((i) => texts[i]).join(`

`), encoding: "utf-8", maxBuffer: 1 << 26 });
    if (r.error)
      throw r.error;
    if (r.status !== 0)
      throw new Error(`${binary}: exit ${r.status}: ${(r.stderr ?? "").slice(0, 500)}`);
    for (const line of r.stdout.split(`
`)) {
      if (!line.includes('"DetectorName"'))
        continue;
      const f = JSON.parse(line);
      const at = group.find((i) => f.Raw && texts[i].includes(f.Raw)) ?? group[0];
      findings.push({ detector: f.DetectorName, textIndex: at, text: texts[at] });
    }
  }
  return { batches: groups.length, findings };
}
function ordinaryTexts() {
  const dirs = ["src", "tests", "lib/util", "docs/notes", "tmp/out", "pkg/core", "app/views", "bin", "etc/conf", "var/log"];
  const files = ["main.ts", "index.js", "README.md", "setup.py", "Makefile", "notes.txt", "report.csv", "build.rs", "run.sh", "main.c"];
  const cmds = [
    (d, f) => `ls -la ${d}`,
    (d, f) => `cat ${d}/${f}`,
    (d, f) => `grep -rn "TODO" ${d}`,
    (d, f) => `wc -l ${d}/${f}`,
    (d, f) => `head -n 20 ${d}/${f}`,
    (d, f) => `mkdir -p ${d}/new && cp ${f} ${d}/new/`,
    (d, f) => `rg --files ${d} | sort | uniq -c`,
    (d, f) => `sed -n '1,40p' ${d}/${f}`,
    (d, f) => `python3 -m pytest ${d} -q`,
    (d, f) => `diff -u ${d}/${f} ${d}/${f}.orig`
  ];
  const out = [];
  for (const d of dirs)
    for (const f of files)
      for (const c of cmds.slice(0, 4))
        out.push(c(d, f));
  cmds.slice(4).forEach((c, i) => dirs.forEach((d) => out.push(c(d, files[(i + d.length) % files.length]))));
  const topics = [
    "rust lifetimes",
    "python list comprehension",
    "how to center a div",
    "postgres index tuning",
    "kubernetes pod restart policy",
    "typescript generics",
    "bash for loop over files",
    "git rebase interactive",
    "regex lookahead",
    "linux file permissions",
    "tcp handshake",
    "utf8 vs utf16",
    "binary search tree",
    "unit test naming",
    "json schema validation",
    "http caching headers",
    "css grid layout",
    "react hooks rules",
    "go channels tutorial",
    "swift optionals",
    "sourdough starter",
    "marathon training plan",
    "tomato plant care",
    "chess opening theory",
    "learning spanish verbs",
    "home espresso grinder",
    "bird migration routes",
    "mortgage rate trends"
  ];
  const shapes = [
    (t) => `${t}`,
    (t) => `${t} example`,
    (t) => `what is ${t}`,
    (t) => `${t} best practices`,
    (t) => `${t} vs alternatives`,
    (t) => `${t} explained simply`,
    (t) => `why ${t} matters`,
    (t) => `${t} common mistakes`,
    (t) => `learn ${t} in one hour`,
    (t) => `${t} 2026 guide`
  ];
  for (const t of topics)
    for (const s of shapes)
      out.push(s(t));
  return [...new Set(out)];
}
function checkTrufflehogCorpus(opts) {
  const mayContainSecret = createPrefilter(opts.keywords, opts.refinedOwners);
  const { cases, unresolved } = extractCorpus(opts.sourceTree, { go: opts.go, extractor: opts.extractor });
  const positives = cases.filter((c) => c.positive && c.registered);
  const missed = findMisses(cases, mayContainSecret);
  const candidates = [...cases.filter((c) => !c.positive || !c.registered).map((c) => c.input), ...ordinaryTexts(), ...opts.extraNegatives ?? []];
  const clean = [...new Set(candidates)].filter((t) => !mayContainSecret(t));
  const { batches, findings } = replayClean(clean, opts.binary);
  const positiveFindings = replayClean(positives.map((c) => c.input), opts.binary).findings.length;
  return {
    ok: missed.length === 0 && findings.length === 0 && positiveFindings > 0,
    positiveFindings,
    positives: positives.length,
    detectorsWithPositives: new Set(positives.map((c) => c.detector)).size,
    unregisteredPositives: cases.filter((c) => c.positive && !c.registered).length,
    missed,
    unresolved,
    negativesReplayed: clean.length,
    batches,
    findings
  };
}

// src/egress/installed-version.ts
import { randomBytes } from "crypto";
import { spawnSync as spawnSync2 } from "child_process";
import { accessSync, closeSync as closeSync2, constants as constants2, existsSync, openSync as openSync2, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "fs";
import { homedir } from "os";
import { delimiter, dirname, isAbsolute, join as join2, resolve, sep } from "path";

// src/egress/own-file.ts
import { closeSync, constants, fstatSync, openSync, readSync } from "fs";
function readUpTo(fd, maxBytes) {
  const chunks = [];
  for (let total = 0;; ) {
    const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, maxBytes + 1 - total));
    const n = readSync(fd, chunk, 0, chunk.length, null);
    if (n === 0)
      return Buffer.concat(chunks).toString("utf8");
    total += n;
    if (total > maxBytes)
      throw new Error("longer than the limit");
    chunks.push(chunk.subarray(0, n));
  }
}
function withOwnFile(file, maxBytes, use) {
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd);
    const uid = process.getuid?.();
    if (!st.isFile() || st.size > maxBytes || uid !== undefined && st.uid !== uid || (st.mode & 18) !== 0)
      throw new Error("not a small file of this user");
    return use(fd, st);
  } finally {
    try {
      closeSync(fd);
    } catch {}
  }
}
var readOwnFile = (file, maxBytes) => withOwnFile(file, maxBytes, (fd) => readUpTo(fd, maxBytes));

// src/egress/installed-version.ts
function findBinary(name, pathVar) {
  for (const dir of (pathVar ?? "").split(delimiter)) {
    if (!dir)
      continue;
    const candidate = resolve(dir, name);
    try {
      if (statSync(candidate).isFile()) {
        accessSync(candidate, constants2.X_OK);
        return candidate;
      }
    } catch {}
  }
  return null;
}
var real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
};
function accountHome() {
  const ask = (program, args) => spawnSync2(program, args, { encoding: "utf-8", timeout: 1000 }).stdout?.trim() ?? "";
  const name = ask("/usr/bin/id", ["-un"]);
  const home = /^\w[\w.-]*$/.test(name) ? ask("/bin/sh", ["-c", `echo ~${name}`]) : "";
  return real(isAbsolute(home) ? home : homedir());
}
function inProject(dir, from) {
  for (let at = real(from);dirname(at) !== at; at = dirname(at)) {
    if (dir !== at && !dir.startsWith(at + sep))
      continue;
    if ((existsSync(join2(at, ".git")) || existsSync(join2(at, ".claude"))) && at !== accountHome())
      return true;
  }
  return false;
}
function findTrufflehog(pathVar = process.env.PATH) {
  const from = [process.cwd(), process.env.CLAUDE_PROJECT_DIR].filter((f) => !!f);
  for (const dir of (pathVar ?? "").split(delimiter)) {
    if (!isAbsolute(dir))
      continue;
    const found = findBinary("trufflehog", dir);
    if (found && !from.some((f) => inProject(real(dir), f)))
      return found;
  }
  return null;
}
var VERSION_TIMEOUT_MS = 5000;
var memo;
function installedTrufflehogVersion(pathVar = process.env.PATH, timeoutMs = VERSION_TIMEOUT_MS, path = findTrufflehog(pathVar)) {
  if (!path)
    return null;
  let st;
  try {
    st = statSync(path);
  } catch {
    return null;
  }
  const key = `${path}:${st.mtimeMs}:${st.size}`;
  if (memo?.key === key)
    return memo.version;
  const file = join2(process.env.TMPDIR || "/tmp", `aka-trufflehog-version-${process.getuid?.() ?? 0}.json`);
  try {
    const c = JSON.parse(readOwnFile(file, 64 * 1024));
    if (c.path === path && c.mtimeMs === st.mtimeMs && c.size === st.size && /^\d+\.\d+\.\d+$/.test(c.version)) {
      memo = { key, version: c.version };
      return c.version;
    }
  } catch {}
  const r = spawnSync2(path, ["--version", "--no-update"], { encoding: "utf-8", timeout: timeoutMs, killSignal: "SIGKILL" });
  const out = r.status === 0 ? `${r.stdout ?? ""}${r.stderr ?? ""}` : "";
  const version = /(\d+\.\d+\.\d+)/.exec(out)?.[1] ?? null;
  memo = { key, version };
  if (version) {
    const tmp = `${file}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
    let fd;
    let created = false;
    try {
      fd = openSync2(tmp, "wx", 384);
      created = true;
      writeFileSync(fd, JSON.stringify({ path, mtimeMs: st.mtimeMs, size: st.size, version }));
      closeSync2(fd);
      fd = undefined;
      renameSync(tmp, file);
    } catch {
      if (fd !== undefined)
        try {
          closeSync2(fd);
        } catch {}
      if (created)
        try {
          unlinkSync(tmp);
        } catch {}
    }
  }
  return version;
}

// src/egress/keyword-lists.ts
import { isAbsolute as isAbsolute2, join as join3 } from "path";
var MAX_LIST_BYTES = 8 * 1024 * 1024;
var VERSION_RE = /^\d+\.\d+\.\d+$/;
var keywordListDir = () => import.meta.dirname;
var keywordFile = (dir, version) => join3(dir, `trufflehog-keywords-${version}.json`);
var nonNegInt = (v) => Number.isInteger(v) && v >= 0;
var lowerWord = (k) => typeof k === "string" && k.length > 0 && !/[A-Z]/.test(k);
function parseList(raw, version) {
  const c = JSON.parse(raw);
  if (!c || typeof c !== "object" || c.version !== version || typeof c.source !== "string" || !c.source)
    return null;
  if (!Array.isArray(c.keywords) || c.keywords.length === 0 || !c.keywords.every(lowerWord))
    return null;
  const check = c.check;
  if (!check || !nonNegInt(check.positives) || !nonNegInt(check.missed) || !nonNegInt(check.negativesReplayed) || !nonNegInt(check.findings) || check.positives === 0 || check.missed !== 0 || check.findings !== 0)
    return null;
  let refinedOwners;
  if (c.refinedOwners !== undefined) {
    const o = c.refinedOwners;
    if (!o || typeof o !== "object" || Array.isArray(o))
      return null;
    for (const v of Object.values(o))
      if (!Array.isArray(v) || !v.every((s) => typeof s === "string"))
        return null;
    refinedOwners = o;
  }
  return { version, keywords: c.keywords, ...refinedOwners ? { refinedOwners } : {} };
}
var cached = new Map;
function keywordsForVersion(version, dir = keywordListDir()) {
  if (version === SHIPPED_KEYWORDS.version)
    return SHIPPED_KEYWORDS;
  if (!VERSION_RE.test(version))
    return null;
  const file = keywordFile(dir, version);
  try {
    return withOwnFile(file, MAX_LIST_BYTES, (fd, st) => {
      const id = `${st.dev}:${st.ino}:${st.mtimeMs}:${st.size}`;
      const hit = cached.get(file);
      if (hit?.id === id)
        return hit.list;
      let list = null;
      try {
        list = parseList(readUpTo(fd, MAX_LIST_BYTES), version);
      } catch {}
      cached.set(file, { id, list });
      return list;
    });
  } catch {
    return null;
  }
}
var warnedFor = new Set;

// src/egress/keywords-refresh.ts
var REFRESH_EXIT = {
  written: 0,
  error: 1,
  noTrufflehog: 3,
  missingTool: 4,
  checkFailed: 5
};
var TRUFFLEHOG_REPO = "https://github.com/trufflesecurity/trufflehog.git";
function listFromDump(byDetector) {
  const owners = Object.create(null);
  for (const [detector, keywords] of Object.entries(byDetector)) {
    for (const raw of keywords ?? []) {
      const keyword = raw.replace(/[A-Z]/g, (c) => c.toLowerCase());
      if (!keyword)
        continue;
      if (!Object.hasOwn(owners, keyword))
        owners[keyword] = [];
      owners[keyword].push(detector.replace(/^\*/, ""));
    }
  }
  const keywords = Object.keys(owners).sort();
  const refinedOwners = Object.fromEntries(Object.keys(REFINED_KEYWORDS).sort().map((k) => [k, [...new Set(Object.hasOwn(owners, k) ? owners[k] : [])].sort()]));
  return { keywords, refinedOwners };
}
var FEATURE_IMPORT = '"github.com/trufflesecurity/trufflehog/v3/pkg/feature"';
var FLAG_USE = /^return !feature\.([A-Z]\w*)\.Load\(\)$/;
function detectorFlags(defaults) {
  const flags = new Set;
  for (const line of defaults.split(`
`).map((l) => l.trim())) {
    if (line.startsWith("//") || !/\bfeature\.|pkg\/feature"/.test(line))
      continue;
    if (line.replace(/^import /, "") === FEATURE_IMPORT)
      continue;
    const flag = FLAG_USE.exec(line)?.[1];
    if (!flag)
      throw new Error(`defaults.go uses a feature flag in a form this command does not know: ${line.slice(0, 200)}`);
    flags.add(flag);
  }
  return [...flags];
}
function keywordDumpSource(tree) {
  const defaults = readFileSync(join4(tree, "pkg", "engine", "defaults", "defaults.go"), "utf8");
  const flags = detectorFlags(defaults);
  return main_go_default.replace(`	//IMPORT
`, flags.length ? `	${FEATURE_IMPORT}
` : "").replace(`	//FLAGS
`, flags.map((f) => `	feature.${f}.Store(true)
`).join(""));
}
function dumpKeywords(tree, go) {
  writeNew(join4(tree, "kwdump_main.go"), `//go:build ignore

${keywordDumpSource(tree)}`);
  return JSON.parse(run(go, ["run", "kwdump_main.go"], tree));
}
function run(cmd, args, cwd) {
  const r = spawnSync3(cmd, args, { cwd, encoding: "utf-8", maxBuffer: 1 << 28 });
  if (r.error)
    throw r.error;
  if (r.status !== 0)
    throw new Error(`${cmd} ${args[0]}: exit ${r.status}: ${(r.stderr ?? "").trim().slice(0, 500)}`);
  return r.stdout;
}
function writeAtomic(file, body) {
  mkdirSync(dirname2(file), { recursive: true, mode: 448 });
  const tmp = `${file}.${process.pid}.${randomBytes2(8).toString("hex")}.tmp`;
  let fd;
  let created = false;
  try {
    fd = openSync3(tmp, "wx", 384);
    created = true;
    writeFileSync2(fd, body);
    closeSync3(fd);
    fd = undefined;
    renameSync2(tmp, file);
  } catch (e) {
    if (fd !== undefined)
      try {
        closeSync3(fd);
      } catch {}
    if (created)
      try {
        unlinkSync2(tmp);
      } catch {}
    throw e;
  }
}
function writeNew(file, body) {
  rmSync2(file, { force: true });
  writeFileSync2(file, body, { flag: "wx", mode: 384 });
}
var say = (line) => {
  process.stdout.write(`guard-core: ${line}
`);
};
var fail = (line) => {
  process.stderr.write(`guard-core: ${line}
`);
};
function keywordsRefresh(dir = keywordListDir()) {
  const pathVar = process.env.PATH;
  const binary = findBinary("trufflehog", pathVar);
  if (!binary) {
    fail("trufflehog is not installed (not found on PATH)");
    return REFRESH_EXIT.noTrufflehog;
  }
  const version = installedTrufflehogVersion(pathVar, undefined, binary);
  if (!version) {
    fail(`could not read the version of ${binary}`);
    return REFRESH_EXIT.error;
  }
  const file = keywordFile(dir, version);
  if (keywordsForVersion(version, dir)) {
    say(`keywords for trufflehog ${version} already current (${version === SHIPPED_KEYWORDS.version ? "shipped list" : file})`);
    return REFRESH_EXIT.written;
  }
  const git = findBinary("git", pathVar);
  const go = findBinary("go", pathVar);
  const missing = [git ? "" : "git", go ? "" : "go"].filter(Boolean);
  if (!git || !go) {
    fail(`keywords refresh needs git and go on PATH; missing: ${missing.join(", ")}`);
    return REFRESH_EXIT.missingTool;
  }
  let work;
  try {
    work = mkdtempSync2(join4(tmpdir2(), "gc-keywords-refresh-"));
    const tree = join4(work, "trufflehog");
    run(git, ["clone", "--quiet", "--depth", "1", "--branch", `v${version}`, "-c", "advice.detachedHead=false", TRUFFLEHOG_REPO, tree]);
    const source = run(git, ["-C", tree, "rev-parse", "HEAD"]).trim();
    if (!/^[0-9a-f]{40}$/.test(source))
      throw new Error(`git rev-parse: unexpected output ${JSON.stringify(source.slice(0, 80))}`);
    const { keywords, refinedOwners } = listFromDump(dumpKeywords(tree, go));
    if (keywords.length === 0)
      throw new Error("the keyword dump holds no keywords");
    const extractor = join4(work, "corpus_main.go.txt");
    writeNew(extractor, corpus_main_go_default);
    const r = checkTrufflehogCorpus({ sourceTree: tree, keywords, refinedOwners, binary, go, extractor });
    if (!r.ok) {
      fail(`keyword check failed for trufflehog ${version}: missed ${r.missed.length}, findings ${r.findings.length}, ` + `binary findings on positives ${r.positiveFindings}; nothing written`);
      return REFRESH_EXIT.checkFailed;
    }
    writeAtomic(file, JSON.stringify({
      version,
      source,
      keywords,
      refinedOwners,
      check: { positives: r.positives, missed: 0, negativesReplayed: r.negativesReplayed, findings: 0 }
    }) + `
`);
    if (!keywordsForVersion(version, dir))
      throw new Error(`${file} was written but is not accepted as a keyword list`);
    say(`wrote keywords for trufflehog ${version}: ${keywords.length} keywords; check ${r.positives} positives, 0 missed, ` + `${r.negativesReplayed} negatives, 0 findings (${file})`);
    return REFRESH_EXIT.written;
  } catch (e) {
    fail(`keywords refresh failed for trufflehog ${version}: ${e.message}`);
    return REFRESH_EXIT.error;
  } finally {
    if (work !== undefined)
      try {
        rmSync2(work, { recursive: true, force: true });
      } catch {
        fail(`could not remove the work dir ${work}`);
      }
  }
}

// src/cli.ts
var USAGE = `usage: guard-core keywords refresh [--dir <absolute path of the folder guard-core.js is in>]
`;
function main(argv) {
  const [noun, verb, flag, dir, ...rest] = argv;
  if (noun === "keywords" && verb === "refresh" && rest.length === 0) {
    if (flag === undefined)
      return keywordsRefresh();
    if (flag === "--dir" && dir !== undefined && isAbsolute3(dir)) {
      if (existsSync2(join5(dir, "guard-core.js")))
        return keywordsRefresh(dir);
      process.stderr.write(`guard-core: guard-core.js is not in ${dir}, so no guard would read a list there; nothing written
`);
      return REFRESH_EXIT.error;
    }
  }
  process.stderr.write(USAGE);
  return 2;
}
if (import.meta.main)
  process.exit(main(process.argv.slice(2)));
export {
  main
};

<?php
// SPDX-License-Identifier: AGPL-3.0-only
// The small server for "Share this log for study" (T16b). It takes the numbers of an AI log that a researcher chose to send, and deletes them
// when that researcher asks. It writes down nothing else: no internet address, no time, no cookie, no header. It also resets the time of each
// file, but the computer it runs on may still know when a file last changed, and the website's own log may have the sender's address.
// It has the same lists as share.js, and test/share.test.js checks that they are the same.
//
// Before it works, fill in DATA_FOLDER: the full path of an existing folder that no website shows. Until then it refuses everything.
const DATA_FOLDER = '';
const MOST_BYTES = 2000000, MOST_FILES = 20000, MOST_KEPT = 500000000, MOST_IN_AN_HOUR = 600;

ini_set('display_errors', '0');

const WORDS = 'claude opus sonnet haiku fable mythos gpt chatgpt oss codex gemini gemma flash pro lite ultra nano mini max turbo preview exp experimental latest qwen qwq llama mistral mixtral ministral magistral nemo phi deepseek granite command olmo smollm falcon solar glm kimi minimax small medium large tiny it instruct chat text think thinking reasoning distill moe dense vision vl coder code qat gguf mlx';
const CHROME = 'chrome built-in (gemini nano)';
const MODEL_PART = '/^(e?\d{1,3}b|\d{1,4}[mk]|\d[no]|[kovra]\d{1,2}|a\d{1,2}b|fp16|bf16|int[48]|[48]bit|00\d)$/D';
const DATE = '/^(20[23]\d((0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01]))?|2[3-9](0[1-9]|1[0-2]))$/D';
const MOST_MINUTES = 2635200;
const KEYS = [
  'request' => ['n', 'type', 'job', 'company', 'model', 'minute', 'seconds', 'tokensSent', 'tokensBack', 'result'],
  'decision' => ['n', 'type', 'request', 'on', 'decision', 'company', 'model', 'minute'],
];
const FIXED = [
  'job' => ['suggest codes for a passage', 'suggest codes for a transcript', 'read for a question', 'write an answer', 'suggest themes', 'other'],
  'on' => ['code', 'theme'],
  'decision' => ['accepted', 'changed', 'rejected', 'undone', 'other'],
  'company' => ['Built-in AI', 'Ollama', 'Claude', 'ChatGPT', 'Gemini', 'other'],
  'result' => ['answered', 'did not work', 'stopped', 'no answer recorded', 'other'],
];

function answer(int $status, bool $ok): void {
  http_response_code($status);
  header('Content-Type: application/json');
  header('Access-Control-Allow-Origin: *');   // the page that sends is sealed, so it has no origin of its own
  header('Cache-Control: no-store');
  echo $ok ? '{"ok":true}' : '{"ok":false}';
  exit;
}

function is_model($s): bool {
  if (!is_string($s)) return false;
  if ($s === 'other' || $s === CHROME) return true;
  if (strlen($s) > 60 || !preg_match('/^[a-z][a-z0-9]*([-:_.][a-z0-9]+)*$/D', $s) || !preg_match('/\d/', $s)) return false;
  $words = explode(' ', WORDS);
  $dates = 0;
  $short = 0;
  foreach (preg_split('/[-:_.]/', preg_replace('/[-_:]q\d(_[k01])?(_[sml])?(?=$|-)/D', '', $s, 1)) as $x) {
    if (preg_match('/^\d{1,2}$/D', $x)) { if (++$short > 4) return false; continue; }
    if (preg_match(DATE, $x)) { if (++$dates > 1) return false; continue; }
    if (in_array($x, $words, true) || preg_match(MODEL_PART, $x)) continue;
    if (preg_match('/^([a-z]+)\d{1,2}[no]?$/D', $x, $m) && in_array($m[1], $words, true)) continue;
    return false;
  }
  return true;
}

function is_row($r): bool {
  if (!is_array($r) || !isset($r['type']) || !is_string($r['type']) || !isset(KEYS[$r['type']]) || array_keys($r) !== KEYS[$r['type']]) return false;
  foreach ($r as $k => $v) {
    if ($k === 'type') continue;
    if ($k === 'model') { if (!is_model($v)) return false; continue; }
    if (isset(FIXED[$k])) { if (!in_array($v, FIXED[$k], true)) return false; continue; }
    if ($v !== null && (!is_int($v) || $v < 0)) return false;
    if ($k === 'minute' && $v > MOST_MINUTES) return false;
  }
  return true;
}

// The text again, made from what was understood of it. If it is not the same, letter for letter, something else was in it.
function same_text(string $text, string $code, array $rows): bool {
  $lines = array_map(function ($r) { return json_encode($r, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE); }, $rows);
  return $text === '{"format":"margin-qda-ai-log","version":1,"share":"' . $code . '","entries":[' . "\n" . implode(",\n", $lines) . "\n]}";
}

try {
  if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') answer(405, false);
  if (DATA_FOLDER === '' || !is_dir(DATA_FOLDER) || !is_writable(DATA_FOLDER)) answer(503, false);

  $text = file_get_contents('php://input', false, null, 0, MOST_BYTES + 1);
  if ($text === false || strlen($text) > MOST_BYTES) answer(413, false);
  $m = json_decode($text, true, 8);
  if (!is_array($m) || !isset($m['share']) || !is_string($m['share']) || !preg_match('/^[0-9a-f]{32}$/D', $m['share'])) answer(400, false);
  $code = $m['share'];
  $delete = $text === '{"format":"margin-qda-ai-log","version":1,"share":"' . $code . '","delete":true}';
  if (!$delete) {
    if (!isset($m['entries']) || !is_array($m['entries']) || array_keys($m) !== ['format', 'version', 'share', 'entries']) answer(400, false);
    foreach ($m['entries'] as $r) if (!is_row($r)) answer(400, false);
    if (!same_text($text, $code, $m['entries'])) answer(400, false);
  }

  // One at a time, so that a deletion and a text that is still on its way cannot cross.
  $lock = fopen(DATA_FOLDER . '/lock', 'c');
  if (!$lock || !flock($lock, LOCK_EX)) answer(503, false);
  $name = DATA_FOLDER . '/' . hash('sha256', $code);   // the code itself is only inside the file
  $kept = $name . '.json';
  $gone = $name . '.gone';   // an empty file: this code was deleted, and is refused for good

  if (is_file($name . '.new') && !unlink($name . '.new')) answer(500, false);   // a file from a time that this was stopped in the middle. It may have the numbers, so never say deleted while it is here

  if ($delete && is_file($gone) && !is_file($kept)) answer(200, true);
  if (!($delete && is_file($kept))) {   // asking to delete what is here is always possible. All else is counted, without looking at who asks
    $hour = intdiv(time(), 3600);
    $count = explode(' ', (string) @file_get_contents(DATA_FOLDER . '/count'));
    $n = (int) $count[0] === $hour ? (int) ($count[1] ?? 0) + 1 : 1;
    if ($n > MOST_IN_AN_HOUR) answer(429, false);
    if (file_put_contents(DATA_FOLDER . '/count', $hour . ' ' . $n) === false) answer(500, false);
  }

  if (!$delete && is_file($gone)) answer(410, false);
  if (!($delete && is_file($kept))) {   // nobody can fill the disk
    $files = 0;
    $bytes = $delete ? 0 : strlen($text);
    foreach (scandir(DATA_FOLDER) as $f) { $files++; $bytes += (int) filesize(DATA_FOLDER . '/' . $f); }
    if ($bytes > MOST_KEPT || (!is_file($kept) && $files > MOST_FILES)) answer(503, false);
  }
  if ($delete) {
    $marked = touch($gone, 0);   // first, so that the code is refused even if this is stopped in the middle
    if (is_file($kept) && !unlink($kept)) answer(500, false);
    if (!$marked && !touch($gone, 0)) answer(500, false);   // on a full disk there may only be room for the mark after the numbers are gone
    answer(200, true);
  }
  // Written beside it first, so that a full disk cannot leave half a file.
  if (file_put_contents($name . '.new', $text) !== strlen($text) || !touch($name . '.new', 0) || !rename($name . '.new', $kept)) { @unlink($name . '.new'); answer(500, false); }
  answer(200, true);
} catch (Throwable $e) {
  answer(500, false);
}

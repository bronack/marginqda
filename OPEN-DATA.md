# marginQDA Markdown and open-data exports

Inside a project, **Download a report or data files** offers five downloads. Every file is UTF-8 text made on the computer. No research text is sent anywhere by the export.

These files are not encrypted. Their names use the project name. Only saved work is included; memo text still sitting in an edit box is not. Keep the files as private as the original research.

| Button | File name ending | Contents |
|---|---|---|
| Download report (Markdown) | `.md` | A readable report with the project memo, codebook, tagged passages, passage memos, recording time ranges, and full transcript text. |
| Download codes, passages and memos (JSON) | `.open-data.json` | One versioned JSON document with `files`, `codes`, `passages`, and `memos` arrays. It has no full transcripts. |
| Download codes (CSV) | `.codes.csv` | One row per code. |
| Download passages (CSV) | `.passages.csv` | One row per distinct transcript passage or recording stretch. |
| Download memos (CSV) | `.memos.csv` | One row per project, code, or passage memo. |

These rules are for the Markdown, JSON and CSV files. The Word report and the AI methods appendix do include the AI log. The AI log, AI permissions and AI keys are never included. The original audio and video bytes are never included. A recording's coded start and end times, time-range label, codes, and memo are included. Original Word and PDF binaries are also not included; the Markdown report contains the extracted transcript text that marginQDA keeps.

These are analysis and interchange files, not restorable backups. Use **Save project as a file** for a complete project that marginQDA can open again.

## Markdown report

The report has these sections:

1. Project name, export time, and counts.
2. Project memo.
3. Codebook, with each code's parent, tagged-passage count, description, example, and code memo.
4. Tagged passages and passage memos, grouped by transcript or recording. Several codes on exactly the same range appear together. A passage with a memo but no code is included too. Overlapping ranges remain separate.
5. Full transcripts.

Names used in headings and labels are escaped as Markdown. Longer research text is in fenced blocks. marginQDA chooses a fence longer than any backtick run in that text, so Markdown-like or HTML-like research text stays verbatim. Pasting the report into an AI shares whatever the report contains with that AI service; that sharing is a separate choice made outside marginQDA.

## JSON, version 1

The top-level fields are:

- `format`: always `margin-qda-open-data`.
- `version`: `1`.
- `exported_at`: the ISO 8601 export time.
- `project`: `id`, `name`, `created`, `modified`, and `memo`. A missing memo reads as an empty string.
- `summary`: counts named `transcript_count`, `recording_count`, `code_count`, `passage_count`, `tagged_passage_count`, and `memo_count`. `passage_count` includes memo-only passages.
- `files`, `codes`, `passages`, and `memos`: the arrays described below.

Arrays are sorted for stable reading: codes by name; passages by file, start, and end; memos with the project memo first, then code memos, then passage memos. IDs connect the arrays. JSON `null` means that a field does not apply.

### Files

Every transcript and recording in the project, with or without codes: `id`, `name`, `file_type` (`transcript`, `audio`, or `video`), `added`, and `duration` in seconds for a recording (`null` for a transcript, or when it is not known). There is no transcript text here.

### Codes

Each code has:

- `id`, `name`, `created`.
- `parent_id` and `parent_name`, or `null` for a top-level code.
- `description`, `example`, and `memo`; missing text is an empty string.
- `passage_count`: the number of distinct passages or recording stretches carrying this code.

### Passages

Each passage has:

- `id`: a stable ID for this file and exact range.
- `file_id`, `file_name`, and `file_type` (`transcript`, `audio`, or `video`).
- `start` and `end`. For a transcript these are UTF-16 character offsets into its stored text, with `start` included and `end` excluded. An emoji can therefore count as two units. For a recording they are seconds from the start and can have a fractional part.
- `units`: `characters` for a transcript, `seconds` for a recording. It says what `start` and `end` count.
- `text`: the exact transcript excerpt, or a label such as `0:10 to 0:40` for a recording. It is not an automatic transcription of the recording.
- `codes`: an array with one entry per code on this exact range. Each entry has `id`, `name`, `coding_id`, and `created` (when that code was applied).
- `memo`: the passage memo, or an empty string.
- `memo_created` and `memo_modified`: ISO 8601 times, or `null` when there is no passage memo.

### Memos

This array includes all three memo scopes. Every row has the same fields; fields that do not apply are `null`.

- `id` and `scope`: `project`, `code`, or `passage`.
- `project_id` and `project_name` on every memo.
- `code_id` and `code_name` for a code memo.
- `passage_id`, `file_id`, `file_name`, `file_type`, `start`, `end`, `units`, and `passage_text` for a passage memo.
- `memo`: the memo text.
- `created` and `modified`: ISO 8601 times for a passage memo. marginQDA does not record when a project memo or a code memo was written, so both are `null` for those.

## CSV tables

CSV files have a header row, comma separators, double quotes around every cell, and CRLF row endings. A double quote inside a value is written twice. Line breaks inside a value are preserved inside its quoted cell. A UTF-8 byte-order mark helps spreadsheet programs recognize accents and other Unicode characters. In Python, open the files with `encoding='utf-8-sig'`, or the mark becomes part of the first column's name.

Empty or inapplicable fields are empty cells. Numbers such as offsets, seconds, and code counts are numeric cells. The columns people read come first, and the ids that join the tables come last. Column names match the JSON fields, except that a passage's `id` column is named `passage_id`. Every data row in all three tables includes `project_id` and `project_name`, so a table remains identifiable on its own.

In the passages table, `code_names` lists the names for reading, with `; ` between them. `code_ids`, `coding_ids`, and `coded_at` are JSON-array strings inside the CSV cell. The entries of all four are in the same order. A code name can itself contain a semicolon, so join tables by `code_ids`, not by name.

A file with no codes and no memos is not in any of the three tables. The JSON `files` list has every file.

Three things to know about spreadsheet programs:

- They may turn a cell such as `007` or `3-4` into a number or a date. Import the column as text to stop that.
- Excel holds at most 32,767 characters in one cell. Use the JSON file for longer passages.
- Import the files with a comma as the separator. If a program splits them at semicolons or tabs, the table is scrambled and the formula protection below does not hold.

### Spreadsheet formula protection

Spreadsheet programs can treat a text cell beginning with `=`, `+`, `-`, or `@` (or their full-width forms) as a formula, even when the CSV cell is quoted. To prevent research text from being run as a formula, marginQDA adds one leading apostrophe to such a text cell, including when the marker follows leading spaces or invisible characters. Depending on the program, you may see that apostrophe in the cell. Ordinary text can get one too, such as a line that starts with a dash.

This protection changes the CSV value seen by other tools: remove that added apostrophe if your analysis tool needs the original text. JSON values and research text inside Markdown fences keep the original text unchanged; spreadsheet protection applies only to CSV.

## Small JSON example

```json
{
  "format": "margin-qda-open-data",
  "version": 1,
  "exported_at": "2026-12-22T12:00:00.000Z",
  "project": {
    "id": "p1",
    "name": "Example study",
    "created": "2026-12-01T09:00:00.000Z",
    "modified": "2026-12-01T10:00:00.000Z",
    "memo": "A project memo."
  },
  "summary": {
    "transcript_count": 1,
    "recording_count": 0,
    "code_count": 1,
    "passage_count": 1,
    "tagged_passage_count": 1,
    "memo_count": 2
  },
  "files": [
    {
      "id": "f1",
      "name": "interview.txt",
      "file_type": "transcript",
      "added": "2026-12-01T09:30:00.000Z",
      "duration": null
    }
  ],
  "codes": [
    {
      "id": "k1",
      "name": "Noise",
      "parent_id": null,
      "parent_name": null,
      "description": "Talk about noise.",
      "example": "",
      "memo": "",
      "created": "2026-12-01T09:40:00.000Z",
      "passage_count": 1
    }
  ],
  "passages": [
    {
      "id": "pm:f1:0:12",
      "file_id": "f1",
      "file_name": "interview.txt",
      "file_type": "transcript",
      "start": 0,
      "end": 12,
      "units": "characters",
      "text": "It was loud.",
      "codes": [
        {
          "id": "k1",
          "name": "Noise",
          "coding_id": "c1",
          "created": "2026-12-01T09:50:00.000Z"
        }
      ],
      "memo": "A passage memo.",
      "memo_created": "2026-12-01T09:55:00.000Z",
      "memo_modified": "2026-12-01T09:55:00.000Z"
    }
  ],
  "memos": [
    {
      "id": "project:p1",
      "scope": "project",
      "project_id": "p1",
      "project_name": "Example study",
      "code_id": null,
      "code_name": null,
      "passage_id": null,
      "file_id": null,
      "file_name": null,
      "file_type": null,
      "start": null,
      "end": null,
      "units": null,
      "passage_text": null,
      "memo": "A project memo.",
      "created": null,
      "modified": null
    }
  ]
}
```

The example's `memos` array is abbreviated: the passage's memo would be a second entry with `scope` set to `passage`.

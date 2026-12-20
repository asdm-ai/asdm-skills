# Changelog

All notable changes to this repository are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Each skill is versioned on its own; a skill's changes are listed in the `CHANGELOG.md` inside its directory, and this file records repository-wide changes only.

## [Unreleased]

### Added

- A release workflow that records the version of a skill, tags the commit, writes the release notes and publishes the npm package; the release process is documented in the contribution guide.
- A user guide in English and Chinese, and the README in English with a Chinese counterpart.
- `asdm-backlogs-skill` with the `asdm-backlogs` command line: the shared data model of ASDM backlogs — the tracking store, the codes, the document parser, the status rules and the ledger. It uses the SQLite that Node.js ships and requires Node.js 22.13 or later.

### Changed

- The README at the root of the repository introduces the collection as a whole — what each skill does, how to choose and install one, and where its documentation lives; the install, the configuration and the quick start of a skill are described in its own README.
- The documentation under `docs/` is organized per skill: an index page, a page on installation, versions and updates that applies to every skill, and a user guide of its own for each skill — a quick start, the configuration, the basic commands, usage scenarios and common questions. A prompt on the root README and on the index page of the documentation lets an agent guide a person through the installation and the configuration of any skill; each guide opens with a prompt of its own for its skill.
- English documents live under `en-US/` beside their Chinese counterparts under `zh-CN/`, so that documents in the two languages sit at the same depth; the rule is in the contribution guide.
- Every command a skill provides carries the `asdm-` prefix: `ado` is now `asdm-ado`; the rule is in the contribution guide.

## [0.1.0-dev] - 2026-12-16

### Added

- Repository scaffold: Apache 2.0 license, third-party notices, contribution guide with the Developer Certificate of Origin, code of conduct and security policy.
- Continuous integration that runs the test suite on Windows, macOS and Linux, validates every skill against the Agent Skills specification, and scans for committed secrets.
- A sign-off check for every pull request.

---
outline: [2, 3]
---

# Continuous Integration

The CI tests the packages and publishes two kinds of Docker images. Only the packages impacted by a change are tested and built.

| Image | Built from |
|-------|------------|
| `kalisio/krawler` | the Krawler framework, `packages/krawler` |
| `kalisio/k-<job>` | each job, `packages/krawler-<job>` (eg. `krawler-hubeau` → `kalisio/k-hubeau`) |

A job image is built `FROM kalisio/krawler:<tag>`, never from the Krawler sources: Krawler and the jobs have independent release cycles.

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'lineColor': '#333333'}}}%%
flowchart LR
    T1[push all branches]:::trigger --> M[main.yaml]
    T2[push tag]:::trigger --> M
    T3["workflow_dispatch (manual trigger)"]:::trigger --> M
    M --> J1[run_tests]:::job --> S1[run_tests.sh]:::script
    M --> J2[additional_tests]:::job --> S1
    M --> J3[build_krawler]:::job --> S3[build_krawler.sh]:::script
    J3 --> J4
    M --> J4[build_package]:::job --> S4[build_package.sh]:::script
    M --> J5[build_docs]:::job --> S5[build_docs.sh]:::script
    classDef trigger fill:#dae8fc,stroke:#6c8ebf,color:#333333;
    classDef job fill:#d5e8d4,stroke:#82b366,color:#333333;
    classDef script fill:#ffe6cc,stroke:#d79b00,color:#333333;
```

## Triggers

| Trigger | What happens |
|---------|--------------|
| `push` on **`master`** | tests + Krawler and the changed jobs published with the `dev` tag |
| `push` on **any other branch** | tests + Krawler and the changed jobs published with a `dev-<branch>` tag |
| `push` of a **Krawler release tag** `@kalisio/krawler@<version>` | the Krawler image is published with the version as tag, and as `latest` if it is the highest stable version |
| `push` of a **job release tag** `@kalisio/krawler-<job>@<version>` | the job images are published with the version as tag, and as `latest` if it is the highest stable version |
| **manual** (`workflow_dispatch`) | run any job on demand: `run_tests`, `additional_tests`, `build_krawler`, `build_package`, `build_docs` |

On a branch push, the commit message can switch jobs on or off:

| Commit message contains | Effect |
|-------------------------|--------|
| `skip tests` | `run_tests` is skipped |
| `additional tests` | `additional_tests` is run |
| `skip krawler` | `build_krawler` is skipped |
| `skip jobs` | `build_package` is skipped |
| `doc` | `build_docs` is run |

## Jobs

| Job | Script | Result |
|-----|--------|--------|
| **run_tests** | `run_tests.sh` | Tests of the impacted packages + Sonar coverage |
| **additional_tests** | `run_tests.sh` | Tests on a node (24, 26) × mongo (7, 8) matrix |
| **build_krawler** | `build_krawler.sh` | Krawler image, on a node (20, 24) matrix |
| **build_package** | `build_package.sh` | Images of the impacted jobs, built on the Krawler image of the same run |
| **build_docs** | `build_docs.sh` | Documentation |

## Image tags

| Tag | Meaning |
|-----|---------|
| `dev` | latest image from continuous development (`master`) |
| `dev-<custom>` | latest image from another branch |
| `M.m.p` | a precise released version |
| `latest` | latest stable released version |

`latest` is only moved when the released version is the **highest stable version** of the package: a patch released on an older version, or a pre-release, never moves it.

A job builds one image per variant, tagged `<variant>-<tag>` (eg. `kalisio/k-hubeau:hydro-observations-dev`, `kalisio/k-hubeau:hydro-observations-latest`).

## Release

A release is triggered by pushing the release tag of a package, see the [release process](./contributing#releasing).

# Setup and Data Guide

This application is designed as a local planning tool. Runtime data should stay local and should not be committed to a repository.

## Local Data

The app reads and writes data under:

```text
data/
```

The real `data/` folder is ignored by git through `.gitignore`.

## Template Data

Example starter data lives under:

```text
data_template/
```

To start from the sample data, copy `data_template/` to `data/` before running the app.

PowerShell example:

```powershell
Copy-Item -Recurse -Force data_template data
```

Bash example:

```bash
cp -R data_template data
```

## Reset Local Data

Stop the app, delete `data/`, then either:

- Start the app to let it create a minimal default config.
- Copy `data_template/` to `data/` to start from the sample data.

## What Should Be Committed

Commit:

- Application source code.
- `docs/`.
- `data_template/`.
- `requirements.txt`.
- Launcher scripts if useful for the team.

Do not commit:

- Real project planning data.
- Real people/resource data.
- Local exported files.

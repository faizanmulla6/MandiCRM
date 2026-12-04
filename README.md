# MandiCRM — Wholesale Vegetable Commission & Billing Software

Standalone Windows CRM & Billing application for Wholesale Vegetable Commission Agents, built with **Node.js (v24+)** and **built-in SQLite (`node:sqlite`)** — zero external npm dependencies required.

## Quick Start (Windows Standalone)

1. Double-click **`run.bat`** (or **`run_silent.vbs`** to run without a console window).
2. Your browser will open automatically to `http://127.0.0.1:5050`.
3. On first launch, complete the **First-Time Setup** (Admin login, Firm Details, Default Commission %, optional Staff User, and optional Farmers/Buyers CSV upload).
4. To stop the background app, double-click **`stop.bat`**.

## Data & Backups

- Running via `run.bat` / `run_silent.vbs` (`STANDALONE_MODE=1`), the database is stored safely in `%LOCALAPPDATA%\VegetableCommissionCRM\mandi_crm.db`.
- Running directly via `npm start`, the database is stored in `.\data\mandi_crm.db`.
- Use **6. My Accounts → Database Backup & Restore** inside the app to download `.db` snapshots or restore from a backup.

## Running Automated Tests

```bash
npm test
```

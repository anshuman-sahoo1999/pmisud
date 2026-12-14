# Project Monitoring Information System (PMIS) - Urban Design
### Housing & Urban Development Department, Government of Odisha

A web-based **Project Monitoring Information System (PMIS)** tailored for the **Urban Design Directorate**, Government of Odisha. The system tracks civic infrastructure, urban water bodies, streetscapes, heritage corridors, and public parks across all **30 districts** and their **Urban Local Bodies (ULBs)**.

---

## 🚀 Technology Stack

- **Frontend**: HTML5, CSS3, Modern JavaScript (ES6+), Leaflet.js (for Odisha GIS District Boundary Geovisualization), SheetJS (`xlsx.full.min.js` for Excel report generation), jsPDF & AutoTable (for PDF report generation).
- **Backend**: Python 3 (FastAPI framework, Uvicorn ASGI server).
- **Database**: **NeonDB (PostgreSQL)** for cloud deployments, with local SQLite available for offline development.

---

## 👥 User Roles & Access Credentials

| Role | Username | Password | Purpose & Capabilities |
| :--- | :--- | :--- | :--- |
| **Admin** | `admin` | `admin123` | Oversees entire state project status via the executive dashboard; exports filtered registries to **Excel (.xlsx)** and **PDF**; expands table and Odisha map in full-screen modal views. |
| **User (Field Officer)** | `user` | `user123` | Full operational access: Creates and updates projects; manages Master Project Types and their dynamic status mappings; updates statuses and remarks. |

*(Quick 1-click role auto-fill buttons are provided on the login page for convenience)*

---

## 🌟 Key Features

### 1. User Page & Navigation
- **Top Header**: Branded header with Government of Odisha emblem, active user role tag, NeonDB connection status pill, and logout button.
- **Navigation Tabs**:
  1. **Dashboard**
  2. **Project Management** (Sub-tabs: *Create Project*, *Update Project*)
  3. **Master Management** (Sub-tabs: *Project Type*, *Project Type Status Mapping*)
  4. **Logout** (returns to login screen)

---

### 2. Interactive Executive Dashboard
- **Comprehensive Filters**:
  - **District Filter**: All 30 Odisha districts (Angul, Balangir, Balasore, Bargarh, Bhadrak, Boudh, Cuttack, Deogarh, Dhenkanal, Gajapati, Ganjam, Jagatsinghpur, Jajpur, Jharsuguda, Kalahandi, Kandhamal, Kendrapara, Kendujhar, Khordha, Koraput, Malkangiri, Mayurbhanj, Nabarangpur, Nayagarh, Nuapada, Puri, Rayagada, Sambalpur, Subarnapur, Sundargarh).
  - **ULB Filter**: Dynamically cascades based on chosen district (e.g. selecting *Khordha* lists *BMC - Bhubaneswar Municipal Corporation, Khordha Municipality, Jatani Municipality, Balugaon NAC, Banapur NAC*).
  - **Project Type Filter**: Pulled dynamically from Master Project Types.
  - **Project Name Filter**: Live keyword search across project titles and remarks.
  - **Current Status Filter**: Filters by active project milestones.
  - **Reset Filters Button**: Quickly resets filters to show all state data.

- **KPI Cards with Explicit Dividers**:
  - `No. of Projects` | *(divider line)* | `No. of Active Projects` | *(divider line)* | `No. of Completed Projects` | *(divider line)* | `Delayed / Pending Projects`

- **Side-by-Side Main Section**:
  - **Left: Table Card Section**:
    - Columns: `Sl. No`, `Name of District`, `Name of the ULB`, `Name of the Project`, `Type of the Project`, `Current Status` (color-coded badge), `Timeline`, and `Remarks`.
    - **"View" Button**: Expands the table into a high-density, full-screen interactive modal view.
  - **Right: Odisha State Map Section**:
    - Interactive vector polygon map of all 30 districts of Odisha powered by official GeoJSON.
    - **"View" Button**: Expands the map into a large interactive map modal.
    - **District Coloring Rules**:
      - 🟢 **Green**: Completed projects in that district.
      - 🔵 **Blue**: In-progress and near completion stage.
      - 🔴 **Red**: Delayed, halted, or not started yet.
      - ⚪ **Gray**: No projects recorded.
    - **Interactive Map Tooltip & Click**: Hovering shows district metrics (Total, Completed, Active, Delayed). Clicking a district automatically filters the entire dashboard.

- **Official Footer**: Housing & Urban Development Department, Govt. of Odisha, live DB status indicator.

---

### 3. Project Management
- **Create Project**:
  - Choose District (Odisha 30 districts dropdown).
  - Choose ULB Name (automatically populated based on selected district).
  - Name of the Project (manual text entry).
  - Type of the Project (loaded from Project Type Master).
  - Current Status (dynamically loaded based on chosen Project Type).
  - Timeline (e.g., `Jan 2026 - Dec 2026`).
  - Remarks (manual text notes).
  - Clicking **"Create Project"** immediately saves to database and reflects in the Admin/User dashboard, table, map, and KPIs.

- **Update Project**:
  - Complete tabular view with filter and search bar.
  - Columns: `Sl. No | District Name | ULB Name | Name of the Project | Type of the Project | Current Status | Timeline | Remarks | Action`.
  - **"Edit" Button**: Opens dynamic status updater where the status options are dynamically populated based on that project's Project Type.
  - **"Delete" Button**: Confirms and deletes project from database and all dashboards.

---

### 4. Master Management
- **Project Type Sub-tab**:
  - Manually create new project types (e.g. *Structural, Pond / Water Bodies, Parks & Open Spaces, Streetscaping, Heritage Precincts, Solid Waste*).
  - Displays list of all types with mapped status counts and project counts.
- **Project Type Status Mapping Sub-tab**:
  - Select Project Type from dropdown.
  - View all mapped statuses for that type.
  - Add / edit / delete statuses under each project type, setting the lifecycle category (*Completed*, *In-Progress*, *Delayed*, *Not Started*) which directly controls the map coloring logic!

---

### 5. Admin Page
- Side navigation bar with:
  1. **Dashboard** (default view)
  2. **Logout**
- Executive dashboard with all filters, KPIs with divider lines, table card, and Odisha state map with dynamic district coloring.
- **Export Capabilities**:
  - 📊 **Export to Excel (.xlsx)**: Generates a spreadsheet report with headers and column auto-widths.
  - 📄 **Export to PDF (.pdf)**: Generates an official report with department title block, summary KPI statistics, and registry table.

---

## ⚙️ NeonDB (PostgreSQL) Database Setup

PMIS is built natively for **NeonDB (Serverless PostgreSQL)**:

1. Create a free PostgreSQL database on [Neon.tech](https://neon.tech).
2. Copy your connection string:
   ```text
   postgresql://username:password@ep-name.us-east-2.aws.neon.tech/neondb?sslmode=require
   ```
3. Set the connection string in your `.env` file:
   ```bash
   NEON_DATABASE_URL=postgresql://username:password@ep-name.us-east-2.aws.neon.tech/neondb?sslmode=require
   ```
4. For a Vercel deployment, add `NEON_DATABASE_URL` in the project's **Settings → Environment Variables**, choose the environments to apply it to, and redeploy. Never commit the connection string to the repository.
5. Local development uses `NEON_DATABASE_URL` from `.env` when configured; without it or when NeonDB is unavailable, the application uses local SQLite (`pmis.db`). Cloud deployments require `NEON_DATABASE_URL` and fail clearly rather than using ephemeral SQLite storage.
6. The **DB Status Pill** can also connect to a URL at runtime. This does not save the URL to the deployment environment, so configure the environment variable separately to keep the connection after a restart or redeploy.

---

## 🏃 Running the Application

To launch the PMIS web server:

```bash
python run.py
```

Open your browser and navigate to:
```text
http://127.0.0.1:8000
```


# DTR Calculator (Daily Time Record)

A streamlined, responsive personal time card application designed to replicate the manual **Time Card** grid with effortless, client-side time tracking, smart AM/PM detection, in-place OJT goal editing, and automatic shift start cut-offs.

---

## Key Features

### 1. In-Place OJT Goal & Progression Tracker
- **No Settings Menu Needed**: The OJT target goal is positioned **directly beside the goal progression bar** in the top navigation header.
- You can directly edit your goal (e.g., `300`, `486`, `500`, or `600` hours) in the input box.
- The progress bar, percentage completion (`0% Completed`), and remaining hours (`300.00 hrs remaining`) update live as you type.

### 2. Shift Start Cut-Off Time (Early Arrival Clamping)
- **Automatic Early Arrival Disregard**:
  - If your official work shift begins at **7:00 AM** and you punch in early at **6:50 AM**, the application automatically disregards the 10 minutes before 7:00 and calculates credited hours starting from 7:00 AM (e.g. `6:50` to `10:00` yields **exactly 3.00 hours**).
  - Preserves your actual entered punch time on the card so you still see what was punched, with a subtle indicator showing it was credited from the cut-off.
- **Configurable in the Toolbar**:
  - Toggle **Start Cut-Off** on or off with 1 click.
  - Customize the morning cut-off (default `7:00`) and afternoon cut-off (default `1:00`).

### 3. Smart AM / PM Context Detection
- **No Redundant AM/PM Toggling**:
  - **A.M. Columns**: Any number entered (`8`, `8:00`, `830`, `9:15`) is automatically recognized as morning (AM). `12` or `12:00` is recognized as 12:00 PM noon.
  - **P.M. Columns**: Any number entered (`1`, `1:00`, `130`, `5`, `5:00`) is automatically recognized as afternoon (PM). You no longer need to type `PM` or 24-hour military times like `13:00` or `17:00`!
  - **Overtime Columns**: Times (`5:00`, `7:30`, etc.) are naturally recognized as evening (PM).
- **Fast Keyboard Entry**:
  - Type `8` [Tab] `12` [Tab] `1` [Tab] `5` and log an 8-hour workday in seconds.
  - Automatically formats on blur (e.g. `8` becomes `8:00`, `1` becomes `1:00`).
  - Press `Enter` or `Down Arrow` to jump to the same time field on the next day.

### 4. Minimalist Header & Client-Side Design
- Focused purely on personal tracking: No unnecessary bureaucratic fields or signature lines.
- Interactive **"FOR THE MONTH OF:"** month picker that automatically determines the number of days in the month and maps each day of the week with weekend styling.

### 5. Multi-Card Management & Grand Summaries
- **Add Multiple Months**: Keep separate cards for each month with the **"Add Month / Card"** button.
- Switch between months via top tabs or the consolidated dashboard table.
- Real-time monthly totals (Regular, Overtime, Total Hours, Days Logged).
- Grand totals across all cards.

---

## How to Run
Open [index.html](file:///d:/vsCode/DTR%20calculator/index.html) in any modern web browser (Google Chrome, Microsoft Edge, Firefox, Safari).
OR
Run this web app instead: https://dtr-calculator-rho.vercel.app/


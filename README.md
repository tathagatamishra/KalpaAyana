# KalpaAyana

KalpaAyana is an interactive Windows 11 live wallpaper with a daily timeline, task deadlines, and optional local AI planning. The wallpaper runs behind your desktop icons on the primary display.

## Install on Windows

1. Download the Windows x64 setup from [GitHub Releases](https://github.com/tathagatamishra/KalpaAyana/releases) and run it. For a portable copy, extract the entire Windows ZIP and run **KalpaAyana.exe**.
2. Open **KalpaAyana** from Start. Both downloads include the .NET runtime. Windows 11 normally includes the Microsoft Edge WebView2 Runtime. If KalpaAyana reports that it’s missing, install the [Evergreen WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/#download-section).
3. Press **Win+D** to see the wallpaper. To close it, right-click the KalpaAyana icon in the Windows notification area and select **Exit KalpaAyana**.

Select **Start KalpaAyana when I sign in** in setup to start it automatically. For the portable copy, open the Startup folder with **Win+R** and `shell:startup`, then add a shortcut to the executable.

## Open the desktop planner

Middle-click a task card or timeline entry on the wallpaper. Schedule entries open the corresponding weekday, and deadlines open their tasks. You can also open the planner from the notification-area icon. In the planner, use the monitor button to show the desktop or **Esc** to hide the window. Launch with `--planner` to open the planner at startup or `--editor-only` for planner-only mode.

The sample portfolio task contains a primary and a fallback plan. Select **Remove samples** in Settings when you’re ready to use your own data.

Middle-click a dated heading or middle-drag horizontally across the headings or timeline to browse from two days before today to two days after. The selected day snaps to the center. Middle-drag the list vertically to scroll, the headings vertically to reposition the timeline, or the focus widget to move it. KalpaAyana saves widget positions. A curved line connects a visible deadline to its task card.

Middle-drag from the time scale to a task card to assign the nearest half-hour deadline on the selected date. Hold **Ctrl** and middle-drag down to stretch the scale or up to shrink it. The scale stays between 8 and 50 pixels per half hour.

## Customize the wallpaper

Open **Settings → Appearance**. Select **Ambient**, **Meadow**, or **Solid**, or use **Choose image…** to import a PNG, JPEG, or WebP from your PC. **My image** lets you return to your imported background after switching to a preset.

Pick a color theme or **Custom**, adjust **Background blur**, and choose **Light**, **Dark**, or **System**. System follows your Windows app color mode. Changes update the desktop and the preview immediately and are saved to your workspace. KalpaAyana keeps a local copy of the imported image. **Reset appearance** restores the default look.

## Plan work and track deadlines

- Create goals with target dates and link tasks to them. Goal progress rolls up the progress of linked tasks.
- Give tasks deadline dates, optional exact times, and priorities. Rescheduling an overdue task keeps the missed deadline in its history. Each task has two independently editable plans with ordered steps, duration estimates, switch conditions, and expected outcomes.
- Mark a task **Blocked**, open **Plan B**, and select **Activate Plan B**. Step completion is saved for both plans so you can revisit Plan A later.
- See deadlines on the calendar and receive Windows reminders while KalpaAyana runs. Use **End-of-day deadline** on a task when the date is known. Imported task history appears separately from its deadline.
- Open **Calendar → Weekly schedule**, select a day, and choose **Add block** or use a block’s edit button to change its name, time, or category. Changes apply to that weekday each week and update the wallpaper immediately. An end time earlier than the start time continues into the following day. Use **Previous** to view the earlier schedule.
- A task linked to scheduled work uses the current week’s work-from-home blocks for its deadline estimate. Other tasks use daily planning hours from **Settings**. Both estimates account for competing tasks due first.

## Connect a local AI model

1. Install and run Ollama for Windows, then download a model that fits your PC. [Ollama for Windows](https://docs.ollama.com/windows) · [Ollama model library](https://ollama.com/search)
2. In KalpaAyana, open **Settings → Local AI · Ollama**, choose **Find models**, select a model, and choose **Save model**.
3. Open **AI Planner**, select a task or goal, add an optional question, and choose **Run AI analysis**. Review the deadline risk, next step, expected outcomes, and the two draft plans. Apply a suggested plan to an existing task, or turn a goal analysis into a linked task with both plans.

KalpaAyana sends the selected task or goal, linked planning details, and estimated workload totals to Ollama on `127.0.0.1:11434` when you request an analysis. The planner and wallpaper work offline without Ollama.

## Workspace and upgrades

Your planner data, timeline layout, reminder history, and imported background are stored in `%LOCALAPPDATA%\KalpaAyana`. To use a separate workspace, launch with `--data` followed by its folder path.

If you used the earlier Dayfield build, exit it before opening KalpaAyana. The first launch copies your existing default workspace into the KalpaAyana folder. If you previously made a startup shortcut, point it to `KalpaAyana.exe`.

### Move your workspace to another PC

1. In KalpaAyana 1.1.1 or later, open **Settings → Workspace transfer → Export workspace** and save the `.json` file.
2. Copy that file to the other PC, then select **Import workspace** in KalpaAyana and choose the file.
3. Confirm the replacement. Your previous workspace is backed up as `before-last-import.json` in the app data folder. You can import that backup to restore it.

The JSON file includes tasks, goals, plans, the weekly schedule, and appearance settings with your custom background when its image file is available. Older `.kalpaayana` exports can also be imported. The model name travels with the settings. Install Ollama and download that model separately on the other PC. Export and import transfer a snapshot of your workspace.

## Build

Install the [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0) and run `dotnet build -c Release` from the repository root. Double-click **Start KalpaAyana.cmd** to launch the build. For an offline build with an existing WebView2 SDK, set the MSBuild property `WebView2SdkPath` to the directory containing the matching Core and WinForms assemblies and native loader.

To make the self-contained Windows x64 ZIP and its SHA-256 checksum, run `./scripts/Build-Release.ps1` from PowerShell. The version comes from `KalpaAyana.csproj`, and output goes in `artifacts/`.

To build a setup executable from that exact ZIP, install [Inno Setup](https://jrsoftware.org/inno-setup/downloads), then run `./scripts/Build-Installer.ps1 -Archive <path-to-zip> -Compiler <path-to-ISCC.exe>`. It produces the setup executable and a separate SHA-256 checksum in `artifacts/`.

## License

KalpaAyana is available under the [MIT License](LICENSE). The release archive includes the notices for the Microsoft components it redistributes.

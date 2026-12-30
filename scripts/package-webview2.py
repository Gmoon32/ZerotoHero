"""Package only generated native runtime files; development toolchains stay outside."""
from pathlib import Path
import json
import os
import re
import zipfile

ROOT=Path(__file__).resolve().parents[1]
stage_name=os.environ.get('ZTH_WEBVIEW2_STAGE') or 'dist'
assert stage_name=='dist' or re.fullmatch(r'\.staging[\\/][a-zA-Z0-9_-]+',stage_name), 'Invalid project-local stage path'
STAGE=ROOT/'apps/webview2'/stage_name
RELEASE=ROOT/'apps/webview2/release'
assert (STAGE/'ZerotoHero.exe').is_file(), 'Build C++ first'
RELEASE.mkdir(parents=True,exist_ok=True)
zip_name=os.environ.get('ZTH_RELEASE_ZIP_NAME') or 'ZerotoHero-WebView2-Windows-x64.zip'
if not re.fullmatch(r'[A-Za-z0-9_.-]+\.zip',zip_name):
    raise ValueError('Expected a ZIP filename without a directory')
target=RELEASE/zip_name
files=sorted(p for p in STAGE.rglob('*') if p.is_file())
assert not any(p.name.lower()=='electron.exe' for p in files)
with zipfile.ZipFile(target,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
    for file in files:archive.write(file,Path('ZerotoHero-WebView2')/file.relative_to(STAGE))
report={'hostBytes':(STAGE/'ZerotoHero.exe').stat().st_size,'stageBytes':sum(p.stat().st_size for p in files),'zipBytes':target.stat().st_size,'artifact':str(target),'excludes':['development toolchain','Electron','bundled Chromium','user data'],'requires':['WebView2 Evergreen Runtime','system Chrome/Edge for Quizlet sync']}
(RELEASE/'package-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')

# Copy to root dist-release folder for convenient 1-click access
import shutil
DIST_RELEASE=ROOT/'dist-release'
DIST_RELEASE.mkdir(parents=True,exist_ok=True)
shutil.copy2(target, DIST_RELEASE/'ZerotoHero-WebView2-Windows-x64.zip')

# Also create standalone ready-to-run folder so user doesn't even need to unzip
STANDALONE=DIST_RELEASE/'ZerotoHero-PC-Standalone'
if STANDALONE.exists():
    # Keep existing portable installations intact, including unexpected local files.
    import tempfile
    STANDALONE = Path(tempfile.mkdtemp(prefix='ZerotoHero-PC-Standalone-', dir=DIST_RELEASE))
shutil.copytree(STAGE, STANDALONE, dirs_exist_ok=True)

(DIST_RELEASE/'package-report-webview2.json').write_text(json.dumps(report,indent=2),encoding='utf-8')

print(f"\n========================================================")
print(f"[SUCCESS] PC Release files are ready at convenient root folder:")
print(f"  -> ZIP package: {DIST_RELEASE / 'ZerotoHero-WebView2-Windows-x64.zip'}")
print(f"  -> Standalone folder (ready-to-run): {STANDALONE / 'ZerotoHero.exe'}")
print(f"========================================================\n")

print(json.dumps(report))

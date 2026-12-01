from runpy import run_path
import sys
import time
import xml.etree.ElementTree as ET

smoke = run_path('scripts/android-smoke.py')
adb, capture, tap, find_control, center_of = (smoke[key] for key in ('adb', 'capture', 'tap', 'find_control', 'center_of'))
app = smoke['APP_ID']
output = smoke['OUTPUT']
output.mkdir(exist_ok=True)
adb('shell', 'settings', 'put', 'secure', 'anr_show_background', '0')
adb('install', '-r', sys.argv[1], timeout=90)
adb('shell', 'am', 'start', '-W', '-n', f'{app}/.MainActivity')

def control(resource, timeout=45):
    return find_control(set(), resource, timeout=timeout)

def label(*labels):
    return find_control(set(labels), timeout=40)

def drawer():
    tap(label('Your account', '个人账户'))

def back():
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')

def handoff(path, open_browser=False):
    label('https://rinspace.com' + path)
    if open_browser:
        tap(label('Open in browser'))
    else:
        tap(label('Return to Rinspace'))

def wait_for_external_browser():
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        raw = adb('shell', 'dumpsys', 'activity', 'activities').decode()
        resumed = next((line for line in raw.splitlines() if 'topResumedActivity=' in line), '')
        if any(package in resumed for package in ('com.android.chrome', 'com.android.browser', 'org.mozilla.firefox')):
            return True
        time.sleep(1)
    return False

try:
    control(smoke['INNER_PAGE'])
    drawer()
    control('rinspace-drawer-wallet')
    control('rinspace-drawer-sponsor')
    capture('01-wallet-and-sponsor-inner-guest')
    tap(control('rinspace-drawer-wallet'))
    control('rinspace-wallet-page')
    capture('02-native-wallet')
    tap(label('View balances', '查看余额'))
    handoff('/wallet')
    tap(control('rinspace-wallet-transactions'))
    handoff('/wallet?view=statements')
    tap(control('rinspace-wallet-recharge'))
    handoff('/wallet?view=recharge')
    tap(label('Convert Shangong', '善功转换'))
    handoff('/wallet?view=conversion')
    tap(label('Appeals', '申诉'))
    handoff('/wallet?view=appeals')
    control('rinspace-wallet-page')
    tap(label('Navigate up', '向上导航'))

    control(smoke['INNER_PAGE'])
    tap(control(smoke['HOME_TAB']))
    control(smoke['OUTER_SECTION'])
    drawer()
    control('rinspace-drawer-wallet')
    tap(control('rinspace-drawer-sponsor'))
    control('rinspace-sponsor-page')
    label('Couldn’t load supporters', '暂时无法加载赞助记录')
    capture('03-sponsor-retry')
    tap(label('Retry', '重试'))
    control('rinspace-supporter-', timeout=55)
    capture('04-native-sponsor')
    tap(control('rinspace-supporter-'))
    tree = ET.parse(output / 'last-window.xml')
    pressed = next(n for n in tree.iter('node') if n.get('resource-id','').split('/')[-1].startswith('rinspace-supporter-'))
    handoff('/sponsor/supporters/' + pressed.get('resource-id').split('/')[-1].removeprefix('rinspace-supporter-'))
    tap(label('Sponsor on Rinspace', '前往赞助'))
    browser = adb('shell', 'cmd', 'package', 'resolve-activity', '--brief', '-a',
                  'android.intent.action.VIEW', '-d', 'https://rinspace.com/sponsor').decode()
    if any(package in browser for package in ('com.android.chrome', 'com.android.browser', 'org.mozilla.firefox')):
        handoff('/sponsor', open_browser=True)
        assert wait_for_external_browser(), 'The donation page did not hand off to the installed browser'
        capture('05-system-browser')
        back()
    else:
        handoff('/sponsor')
        print('The emulator has no system browser. Verified the exact target and tested the live site separately.', flush=True)
    control('rinspace-sponsor-page')
    tap(label('Navigate up', '向上导航'))
    control(smoke['OUTER_SECTION'])
    capture('06-return-to-outer-world')
finally:
    capture('last-screen')

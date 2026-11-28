from pathlib import Path
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET


APP_ID = 'com.rinspace.app'
OUTER_PAGE = {'翻到里世界', 'Flip to the inner world', '全部公告', 'All announcements'}
OUTER_SWITCH = {'翻到表世界', 'Flip to the outer world'}
OUTPUT = Path('device-evidence')


def adb(*args, timeout=25):
    return subprocess.check_output(['adb', *args], timeout=timeout)


def capture(name):
    (OUTPUT / f'{name}.png').write_bytes(adb('exec-out', 'screencap', '-p'))


def find_control(labels):
    expiry = time.monotonic() + 100
    while time.monotonic() < expiry:
        try:
            adb('shell', 'uiautomator', 'dump', '/sdcard/rinspace-window.xml', timeout=17)
            content = adb('exec-out', 'cat', '/sdcard/rinspace-window.xml')
            (OUTPUT / 'last-window.xml').write_bytes(content)
            hierarchy = ET.fromstring(content)
            for node in hierarchy.iter('node'):
                if node.get('package') != APP_ID:
                    continue
                if not labels.intersection((node.get('text'), node.get('content-desc'))):
                    continue
                bounds = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', node.get('bounds', ''))
                if bounds:
                    left, top, right, bottom = map(int, bounds.groups())
                    if right > left and bottom > top:
                        return (left + right) // 2, (top + bottom) // 2
        except (ET.ParseError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
            pass
        time.sleep(2)
    raise RuntimeError(f'Expected to find a visible Rinspace control: {sorted(labels)}')


def main(apk):
    OUTPUT.mkdir(exist_ok=True)
    adb('install', '-r', apk, timeout=90)
    adb('shell', 'am', 'start', '-W', '-n', f'{APP_ID}/.MainActivity')
    try:
        position = find_control(OUTER_SWITCH)
        capture('01-inner')
        adb('shell', 'input', 'tap', *(str(c) for c in position))
        find_control(OUTER_PAGE)
        capture('02-outer')
        adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
        find_control(OUTER_SWITCH)
        capture('03-inner-after-back')
        print('Android WebView smoke passed: cold launch, inner-to-outer switch, and system Back.')
    finally:
        capture('last-screen')


if __name__ == '__main__':
    main(sys.argv[1])

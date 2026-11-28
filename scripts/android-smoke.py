from pathlib import Path
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET


APP_ID = 'com.rinspace.app'
OUTER_PAGE = {'翻到里世界', 'Flip to the inner world', '全部公告', 'All announcements'}
OUTER_SWITCH = {'翻到表世界', 'Flip to the outer world', '切换到表世界', 'Switch to outer world'}
RETRY = {'重试', 'Retry'}
CONVERSATION = {'会话', 'Conversation'}
NATIVE_POST = 'rinspace-open-status-'
NATIVE_DETAIL = 'rinspace-current-status-'
OUTPUT = Path('device-evidence')


def adb(*args, timeout=25):
    return subprocess.check_output(['adb', *args], timeout=timeout)


def capture(name):
    (OUTPUT / f'{name}.png').write_bytes(adb('exec-out', 'screencap', '-p'))


def center_of(node):
    bounds = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', node.get('bounds', ''))
    if bounds:
        left, top, right, bottom = map(int, bounds.groups())
        if right > left and bottom > top:
            return (left + right) // 2, (top + bottom) // 2
    return None


def tap(position):
    adb('shell', 'input', 'tap', *(str(coordinate) for coordinate in position))


def find_control(labels, resource_prefix=None, retry_network=False):
    expiry = time.monotonic() + 100
    labels = {label.casefold() for label in labels}
    retries = 2 if retry_network else 0
    next_retry = 0
    while time.monotonic() < expiry:
        try:
            adb('shell', 'uiautomator', 'dump', '/sdcard/rinspace-window.xml', timeout=17)
            content = adb('exec-out', 'cat', '/sdcard/rinspace-window.xml')
            (OUTPUT / 'last-window.xml').write_bytes(content)
            nodes = list(ET.fromstring(content).iter('node'))
            system_dialog = [node for node in nodes if node.get('package') == 'android']
            if any(node.get('text') == "Pixel Launcher isn't responding" for node in system_dialog):
                for node in system_dialog:
                    if node.get('text') == 'Close app' and (position := center_of(node)):
                        capture('pixel-launcher-dialog')
                        tap(position)
                        print('Dismissed a background Pixel Launcher system dialog.', flush=True)
                        break
            for node in nodes:
                if node.get('package') != APP_ID:
                    continue
                names = (node.get('text', '').casefold(), node.get('content-desc', '').casefold())
                resource_id = node.get('resource-id', '').split('/')[-1]
                matched_resource = resource_prefix and resource_id.startswith(resource_prefix)
                if (labels.intersection(names) or matched_resource) and (position := center_of(node)):
                    return position
                if retries and time.monotonic() >= next_retry and set(names).intersection({'重试', 'retry'}) and (position := center_of(node)):
                    tap(position)
                    retries -= 1
                    next_retry = time.monotonic() + 8
                    print('Retried the timeline after a network error.', flush=True)
                    break
        except (ET.ParseError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
            pass
        time.sleep(2)
    raise RuntimeError(f'Expected to find a visible Rinspace control: {resource_prefix or sorted(labels)}')


def retry_outer_world(position):
    if (adb('shell', 'getprop', 'ro.kernel.qemu').strip() != b'1' and
            adb('shell', 'getprop', 'ro.boot.qemu').strip() != b'1'):
        raise RuntimeError('The network retry test requires the Android emulator.')

    try:
        adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'enable')
        adb('shell', 'svc', 'wifi', 'disable')
        tap(position)
        retry = find_control(RETRY)
        capture('04-network-error')
    finally:
        adb('shell', 'cmd', 'connectivity', 'airplane-mode', 'disable')
        adb('shell', 'svc', 'wifi', 'enable')

    time.sleep(4)
    tap(retry)
    find_control(OUTER_PAGE)
    capture('05-network-recovered')
    print('Android network retry passed: the requested outer-world page loaded after reconnection.')


def main(apk, check_network_retry, check_native_inner):
    OUTPUT.mkdir(exist_ok=True)
    adb('shell', 'settings', 'put', 'secure', 'anr_show_background', '0')
    adb('install', '-r', apk, timeout=90)
    adb('shell', 'am', 'start', '-W', '-n', f'{APP_ID}/.MainActivity')
    try:
        position = find_control(OUTER_SWITCH)
        if check_native_inner:
            post = find_control(set(), NATIVE_POST, retry_network=True)
            capture('01-inner')
            tap(post)
            find_control(CONVERSATION)
            find_control(set(), NATIVE_DETAIL)
            capture('06-native-thread')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), NATIVE_POST)
            position = find_control(OUTER_SWITCH)
        else:
            capture('01-inner')
        if check_network_retry:
            retry_outer_world(position)
        else:
            tap(position)
            find_control(OUTER_PAGE)
        capture('02-outer')
        adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
        find_control(OUTER_SWITCH)
        capture('03-inner-after-back')
        print('Android navigation smoke passed: cold launch, inner-to-outer switch, and system Back.')
    except (RuntimeError, subprocess.SubprocessError):
        try:
            log = adb('logcat', '-d', '-s', 'ReactNativeJS', 'AndroidRuntime')
            (OUTPUT / 'android-app.log').write_bytes(log)
            ping = subprocess.run(['adb', 'shell', 'ping', '-c', '1', '-W', '3', 'rinspace.com'],
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=12, check=False)
            print(ping.stdout.decode(errors='replace'), flush=True)
        except (subprocess.SubprocessError, OSError):
            pass
        raise
    finally:
        capture('last-screen')


if __name__ == '__main__':
    main(sys.argv[1], os.environ.get('CHECK_NETWORK_RETRY') == 'true', os.environ.get('CHECK_NATIVE_INNER') == 'true')

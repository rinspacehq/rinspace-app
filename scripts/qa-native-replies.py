from runpy import run_path
import sys
import xml.etree.ElementTree as ET

smoke = run_path('scripts/android-smoke.py')
adb, capture, tap, find_control = (smoke[key] for key in ('adb', 'capture', 'tap', 'find_control'))
app = smoke['APP_ID']
output = smoke['OUTPUT']
output.mkdir(exist_ok=True)
adb('shell', 'settings', 'put', 'secure', 'anr_show_background', '0')
adb('install', '-r', sys.argv[1], timeout=90)
adb('shell', 'am', 'start', '-W', '-n', f'{app}/.MainActivity')

def control(resource):
    return find_control(set(), resource, timeout=45)

def label(*labels):
    return find_control(set(labels), timeout=45)

def node(resource):
    return next(item for item in ET.parse(output / 'last-window.xml').iter('node')
                if item.get('resource-id', '').split('/')[-1] == resource)

def back():
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')

def drawer():
    tap(label('Your account', '个人账户'))

try:
    control(smoke['INNER_PAGE'])
    tap(control(smoke['INNER_PAGE']))
    tap(label('Live feed', '实时动态'))
    tap(control('rinspace-reply-to-118888888888888801'))
    label('What should we read next?')
    control('rinspace-reply-input')
    assert '@thread-author' not in node('rinspace-reply-input').get('text', '')
    assert node('rinspace-send-post').get('enabled') == 'false'
    capture('01-reply-from-timeline')
    back()
    back()

    tap(control('rinspace-open-status-118888888888888801'))
    control('rinspace-current-status-118888888888888801')
    tap(control('rinspace-reply-to-118888888888888802'))
    label('Try a short article first.')
    control('rinspace-reply-input')
    adb('shell', 'input', 'text', 'That%ssounds%sgood.')
    label('That sounds good.')
    capture('02-reply-to-nested-post')
    tap(control('rinspace-send-post'))
    label('Couldn’t send. Try again. Your draft stays here.', '发送失败，可以重试。草稿会保留在这里。')
    label('That sounds good.')
    capture('03-reply-failed-retains-draft')
    tap(control('rinspace-send-post'))
    control('rinspace-current-status-118888888888888801')
    control('rinspace-thread-reply-118888888888888804')
    label('That sounds good.')
    capture('04-reply-under-original')
    back()
    control(smoke['INNER_PAGE'])
    control('rinspace-open-status-118888888888888801')
    assert all(element.get('resource-id', '').split('/')[-1] != 'rinspace-open-status-118888888888888804'
               for element in ET.parse(output / 'last-window.xml').iter('node'))

    drawer()
    control('rinspace-drawer-creator')
    capture('05-inner-drawer')
    tap(control('rinspace-drawer-settings'))
    control('rinspace-settings-about')
    capture('06-native-settings')
    back()

    tap(control(smoke['HOME_TAB']))
    control(smoke['OUTER_SECTION'])
    drawer()
    tap(control('rinspace-drawer-profile'))
    label('@outer-reader')
    capture('07-native-outer-profile')
    back()
    drawer()
    tap(control('rinspace-drawer-creator'))
    label('My Markdown draft')
    capture('08-native-creator-articles')
    tap(label('Books', '书籍'))
    label('Published book fixture')
    capture('09-native-creator-books')
finally:
    capture('last-screen')

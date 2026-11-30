from runpy import run_path
import sys
import xml.etree.ElementTree as ET

smoke = run_path('scripts/android-smoke.py')
adb, capture, tap, find_control, bounds_of, center_of = (
    smoke[key] for key in ('adb', 'capture', 'tap', 'find_control', 'bounds_of', 'center_of')
)
app = smoke['APP_ID']
output = smoke['OUTPUT']
output.mkdir(exist_ok=True)
adb('shell', 'settings', 'put', 'secure', 'anr_show_background', '0')
adb('install', '-r', sys.argv[1], timeout=90)
adb('shell', 'am', 'start', '-W', '-n', f'{app}/.MainActivity')

def control(resource, timeout=45):
    return find_control(set(), resource, timeout=timeout)

def label(*labels):
    return find_control(set(labels), timeout=45)

def nodes():
    return {item.get('resource-id', '').split('/')[-1]: item
            for item in ET.parse(output / 'last-window.xml').iter('node')}

notice = 'rinspace-publish-notice'
reply = 'rinspace-thread-reply-button'

try:
    tap(control(smoke['INNER_PAGE']))
    tap(label('Live feed', '实时动态'))
    tap(control('rinspace-open-status-118888888888888801'))
    control('rinspace-current-status-118888888888888801')
    tap(control('rinspace-reply-to-118888888888888802'))
    label('Try a short article first.')
    control('rinspace-reply-input')
    adb('shell', 'input', 'text', 'That%ssounds%sgood.')
    tap(control('rinspace-send-post'))

    control(notice, timeout=20)
    state = nodes()
    assert 'rinspace-thread-reply-118888888888888804' in state
    assert bounds_of(state[notice])[3] < bounds_of(state[reply])[1]
    assert state[reply].get('clickable') == 'true'
    capture('01-confirmation-and-reply')
    tap(center_of(state[reply]))
    control('rinspace-reply-input')
    assert notice not in nodes()
    label('What should we read next?')
    capture('02-reply-without-dismissing')
    adb('shell', 'input', 'text', 'One%smore%sreply.')
    tap(control('rinspace-send-post'))

    tap(control('rinspace-view-published-post', timeout=20))
    control('rinspace-current-status-118888888888888805')
    assert notice not in nodes()
    label('One more reply.')
    capture('03-open-confirmed-reply')
finally:
    capture('last-screen')

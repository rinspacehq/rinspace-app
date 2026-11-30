from runpy import run_path
import sys
import xml.etree.ElementTree as ET

smoke = run_path('scripts/android-smoke.py')
adb, capture, tap, find_control, bounds_of = (smoke[key] for key in ('adb', 'capture', 'tap', 'find_control', 'bounds_of'))
app = smoke['APP_ID']
out = smoke['OUTPUT']
out.mkdir(exist_ok=True)
adb('shell', 'settings', 'put', 'secure', 'anr_show_background', '0')
adb('install', '-r', sys.argv[1], timeout=90)
adb('shell', 'am', 'start', '-W', '-n', f'{app}/.MainActivity')

def control(resource, timeout=40):
    return find_control(set(), resource, timeout=timeout)

def label(*labels):
    return find_control(set(labels), timeout=35)

def nodes():
    return {item.get('resource-id', '').split('/')[-1]: item
            for item in ET.parse(out / 'last-window.xml').iter('node')}

def input_text(message):
    control('rinspace-reply-input')
    adb('shell', 'input', 'text', message.replace(' ', '%s'))
    label(message)

root = '118888888888888801'
reply = '118888888888888802'
root_post = 'rinspace-open-status-' + root
sheet = 'rinspace-reply-sheet'

try:
    tap(control(smoke['INNER_PAGE']))
    tap(label('Live feed', '实时动态'))
    tap(control('rinspace-reply-to-' + root))
    label('What should we read next?')
    control(sheet)
    assert bounds_of(nodes()[sheet])[1] > 100
    assert nodes()['rinspace-send-post'].get('enabled') == 'false'
    input_text('One more reply.')
    control('rinspace-send-post')
    _, screen_height = smoke['screen_size']()
    assert bounds_of(nodes()['rinspace-send-post'])[3] < screen_height * 0.72, 'Send must stay above the IME'
    capture('01-reply-sheet-timeline')
    tap(control('rinspace-close-reply'))
    control(root_post)
    assert sheet not in nodes()
    tap(control('rinspace-reply-to-' + root))
    label('One more reply.')
    capture('02-reopened-draft')
    tap(control('rinspace-send-post'))
    control(root_post)
    assert sheet not in nodes()

    tap(control(root_post))
    control('rinspace-current-status-' + root)
    tap(control('rinspace-reply-to-' + reply))
    label('Try a short article first.')
    input_text('That sounds good.')
    capture('03-reply-sheet-thread')
    tap(control('rinspace-send-post'))
    label('Couldn’t send. Try again. Your draft stays here.', '发送失败，可以重试。草稿会保留在这里。')
    label('That sounds good.')
    control(sheet)
    capture('04-failure-keeps-draft')
    tap(control('rinspace-send-post'))
    control('rinspace-current-status-' + root)
    control('rinspace-thread-reply-118888888888888804')
    assert sheet not in nodes() and 'rinspace-publish-notice' not in nodes()
    label('That sounds good.')
    capture('05-reply-in-original-conversation')
    tap(control('rinspace-thread-reply-button'))
    label('What should we read next?')
    control('rinspace-reply-input')
    assert 'One more reply.' not in (nodes()['rinspace-reply-input'].get('text') or '')
    capture('06-write-next-reply')
    tap(control('rinspace-close-reply'))
    control('rinspace-current-status-' + root)

    tap(control(smoke['PUBLISH_TAB']))
    label('Post text', '推文内容')
    assert sheet not in nodes()
    capture('07-new-post-composer')
finally:
    capture('last-screen')

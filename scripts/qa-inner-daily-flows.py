from runpy import run_path
import sys
import time

smoke = run_path('scripts/android-smoke.py')
adb, capture, tap, find_control = (smoke[key] for key in ('adb', 'capture', 'tap', 'find_control'))
app = smoke['APP_ID']
smoke['OUTPUT'].mkdir(exist_ok=True)
adb('shell', 'settings', 'put', 'secure', 'anr_show_background', '0')
adb('install', '-r', sys.argv[1], timeout=90)


def start():
    adb('shell', 'am', 'start', '-W', '-n', f'{app}/.MainActivity')
    find_control(set(), smoke['INNER_PAGE'])


def control(resource):
    return find_control(set(), resource, timeout=45)


def following():
    tap(control(smoke['INNER_PAGE']))
    tap(find_control({'Following', '关注'}, timeout=15))


try:
    start()
    article = control('rinspace-publication-link-279')
    control('rinspace-publication-link-260')
    capture('01-publication-cards')
    tap(article)
    control(smoke['ARTICLE_BODY'])
    capture('02-shared-article-reading')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    tap(control(smoke['PUBLISH_TAB']))
    find_control({'Post text', '推文内容'})
    adb('shell', 'input', 'text', 'Native%spost%sfixture')
    control('rinspace-send-post')
    capture('03-compose-fixed-send')
    tap(control('rinspace-send-post'))
    view = control('rinspace-view-published-post')
    capture('04-publish-feedback')
    tap(view)
    control('rinspace-current-status-118888888888888889')
    control('rinspace-thread-reply-button')
    find_control({'Native post fixture'})
    tap(control('rinspace-post-menu-118888888888888889'))
    tap(find_control({'Edit post', '编辑推文'}))
    find_control({'Native post fixture'})
    adb('shell', 'input', 'keyevent', 'KEYCODE_MOVE_END')
    adb('shell', 'input', 'text', '%supdated')
    capture('05-edit-post')
    tap(find_control({'Save changes', '保存修改'}))
    find_control({'Native post fixture updated'})
    capture('06-edit-confirmed')
    tap(control(smoke['HOME_TAB']))
    following()
    control('rinspace-open-status-118888888888888850')
    width, height = smoke['screen_size']()
    for _ in range(2):
        adb('shell', 'input', 'swipe', str(width // 2), str(height * 73 // 100),
            str(width // 2), str(height * 33 // 100), '350')
        time.sleep(1)
    capture('07-following-before-restart')
    adb('shell', 'am', 'force-stop', app)
    start()
    following()
    control('rinspace-following-latest')
    capture('08-following-restored')
    tap(control('rinspace-following-latest'))
    control('rinspace-open-status-118888888888888850')
    capture('09-following-latest')
finally:
    capture('last-screen')

from pathlib import Path
import json
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET


APP_ID = 'com.rinspace.app'
INNER_PAGE = 'rinspace-inner-feed-picker'
OUTER_SECTION = 'rinspace-outer-section-picker'
HOME_TAB = 'rinspace-tab-home'
TAG_SECTION = {'标签', 'Tags'}
BOOK_SECTION = {'书库', 'Library'}
RETRY = {'重试', 'Retry'}
CONVERSATION = {'会话', 'Conversation'}
AUTHOR_PROFILE = {'查看作者主页', 'View author profile'}
PROFILE = {'个人主页', 'Profile'}
PROFILE_REPLIES = {'推文和回复', 'Posts & replies'}
ACCOUNT_DRAWER = {'个人账户', 'Your account'}
SIGN_IN = {'登录', 'Sign in'}
NATIVE_SIGN_IN = {'登录芥子环', 'Sign in to Rinspace'}
ABOUT = {'关于 App', 'About the app'}
CHECK_UPDATES = {'检查更新', 'Check for updates'}
RECENT = {'最近阅读', 'Recently read'}
ARTICLE = {'阅读', 'Read'}
EDITOR = {'写文章', 'Write article'}
PUBLISH_TAB = 'rinspace-tab-publish'
WRITER_SIGN_IN = {'登录后写文章', 'Sign in to write an article'}
SIGN_IN_OR_REGISTER = {'登录 / 注册', 'Sign in or register'}
PHONE_NUMBER = {'手机号', '手机号码', 'Phone number'}
NATIVE_ARTICLE = 'rinspace-outer-content-'
ARTICLE_BODY = 'rinspace-native-article-body'
PUBLISHED_BODY = 'rinspace-published-body'
NATIVE_POST = 'rinspace-open-status-'
NATIVE_DETAIL = 'rinspace-current-status-'
SEARCH_FIELD = {'搜索词', 'Search query'}
TOPICS = {'话题', 'Topics'}
NEWS = {'新闻', 'News'}
OUTPUT = Path('device-evidence')


def adb(*args, timeout=25):
    return subprocess.check_output(['adb', *args], timeout=timeout)


def capture(name):
    (OUTPUT / f'{name}.png').write_bytes(adb('exec-out', 'screencap', '-p'))


def bounds_of(node):
    bounds = re.fullmatch(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', node.get('bounds', ''))
    if bounds:
        left, top, right, bottom = map(int, bounds.groups())
        if right > left and bottom > top:
            return left, top, right, bottom
    return None


def center_of(node):
    if bounds := bounds_of(node):
        left, top, right, bottom = bounds
        return (left + right) // 2, (top + bottom) // 2
    return None


def tap(position):
    adb('shell', 'input', 'tap', *(str(coordinate) for coordinate in position))


def find_control(labels, resource_prefix=None, retry_network=False, timeout=100):
    expiry = time.monotonic() + timeout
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
    find_control(set(), OUTER_SECTION)
    capture('05-network-recovered')
    print('Android network retry passed: the requested outer-world page loaded after reconnection.')


def screen_size():
    sizes = re.findall(r'(\d+)x(\d+)', adb('shell', 'wm', 'size').decode())
    return tuple(map(int, sizes[-1]))


def find_focused_post():
    width, height = screen_size()
    for attempt in range(5):
        try:
            return find_control(set(), NATIVE_DETAIL, timeout=8)
        except RuntimeError:
            if attempt == 4:
                raise
            adb('shell', 'input', 'swipe', str(width // 2), str(height * 4 // 5),
                str(width // 2), str(height // 4), '350')


def open_publication(path):
    adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d',
        f'https://rinspace.com{path}', '-n', f'{APP_ID}/.MainActivity')


def check_bottom_navigation():
    width, height = screen_size()
    feed = find_control(set(), INNER_PAGE)
    account = find_control(ACCOUNT_DRAWER)
    if not feed[0] < width / 2 < account[0]:
        raise RuntimeError('The inner feed selector and account entry are on the wrong sides.')
    capture('24-inner-header')
    y = str(height * 43 // 100)
    adb('shell', 'input', 'swipe', str(width * 14 // 100), y, str(width * 68 // 100), y, '320')
    drawer_signin = find_control(SIGN_IN, timeout=30)
    if drawer_signin[0] >= width / 2:
        raise RuntimeError('The rightward gesture did not open a left-side drawer.')
    capture('10-native-guest-drawer')
    adb('shell', 'input', 'swipe', str(width * 56 // 100), y, str(width * 11 // 100), y, '320')
    find_control(set(), INNER_PAGE, timeout=18)
    tap(find_control(set(), 'rinspace-tab-search'))
    find_control(SEARCH_FIELD)
    find_control(TOPICS)
    find_control({'热门推文', 'Trending posts'})
    find_control(set(), NATIVE_POST, retry_network=True)
    capture('38-search-trending-posts')
    tap(find_control(NEWS))
    capture('13-mobile-search-discovery')
    tap(find_control(SEARCH_FIELD))
    adb('shell', 'input', 'text', 'Newflicker')
    tap(find_control(set(), 'rinspace-inner-run-search'))
    find_control(set(), 'rinspace-search-result-profile', timeout=30)
    tap(find_control({'清除搜索', 'Clear search'}))
    find_control({'最近搜索', 'Recent searches'})
    capture('39-inner-recent-searches')
    tap(find_control(SEARCH_FIELD))
    adb('shell', 'input', 'text', 'https://rinspace.com/p/117500807061398108')
    tap(find_control(set(), 'rinspace-inner-run-search'))
    find_control(set(), 'rinspace-current-status-117500807061398108')
    find_control(set(), 'rinspace-thread-reply-button')
    capture('40-search-link-to-thread')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    find_control(SEARCH_FIELD)
    tap(find_control(set(), 'rinspace-tab-notifications'))
    find_control(SIGN_IN)
    capture('14-mobile-notifications')
    tap(find_control(set(), HOME_TAB))
    find_control(set(), INNER_PAGE)
    positions = [find_control(set(), resource) for resource in (
        HOME_TAB, PUBLISH_TAB, 'rinspace-tab-search', 'rinspace-tab-notifications')]
    if len({y for _, y in positions}) != 1 or [x for x, _ in positions] != sorted(x for x, _ in positions):
        raise RuntimeError('Expected Home, Publish, Search and Notifications in that order in the bottom bar.')
    capture('25-bottom-navigation-publish')
    print('The guest drawer opened to the right and closed to the left. Home returned from Notifications without switching worlds.', flush=True)


def check_inner_conversations():
    open_publication('/p/117442606284185568')
    find_control(set(), 'rinspace-poll-summary-2', timeout=40)
    find_control({'50%'})
    capture('30-native-poll-results')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')

    open_publication('/p/117468908900365335')
    find_control(set(), 'rinspace-thread-reply-117468908900365335', timeout=40)
    find_control(set(), 'rinspace-open-status-117468907445185428')
    capture('31-native-thread-parent')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')

    open_publication('/p/117364563997968988')
    quoted = find_control(set(), 'rinspace-quoted-post-117360450753306813', timeout=40)
    tap(quoted)
    find_control(set(), 'rinspace-current-status-117360450753306813')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    capture('32-native-quote-card')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')

    open_publication('/@lunifans?world=inner')
    tap(find_control(set(), 'rinspace-profile-followers'))
    find_control(set(), 'rinspace-connection-')
    capture('33-native-followers')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    tap(find_control(set(), 'rinspace-profile-following'))
    tap(find_control(set(), 'rinspace-connection-'))
    find_control(PROFILE)
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    find_control(set(), INNER_PAGE)
    print('Android displayed poll results, linked the thread parent, opened a quote, and browsed following and followers.', flush=True)


def check_inner_photos():
    original_post = '117500807061398108'
    landscape = 'rinspace-open-photo-117500800035093674'
    portrait = 'rinspace-open-photo-117500802150067062'
    open_publication(f'/p/{original_post}')
    find_control(set(), landscape, timeout=45)
    portrait_center = find_control(set(), portrait, timeout=45)
    tiles = {node.get('resource-id', '').split('/')[-1]: bounds_of(node)
             for node in ET.parse(OUTPUT / 'last-window.xml').iter('node')}
    left, top, right, bottom = tiles[landscape]
    second_left, second_top, second_right, second_bottom = tiles[portrait]
    if (second_left <= right or abs(top - second_top) > 2 or abs(bottom - second_bottom) > 2 or
            abs((right - left) / (bottom - top) - 4 / 3) > 0.03 or
            abs((second_right - second_left) / (second_bottom - second_top) - 3 / 4) > 0.03):
        raise RuntimeError(f'Expected aligned previews measuring 4:3 and 3:4, got {tiles[landscape]} and {tiles[portrait]}.')
    capture('37-native-complete-photo-previews')
    tap(portrait_center)
    find_control({'2 / 2'}, timeout=25)
    find_control(set(), 'rinspace-photo-zoom', timeout=55)
    capture('34-native-photo-album')
    width, height = screen_size()
    y = str(height * 44 // 100)
    adb('shell', 'input', 'swipe', str(width * 25 // 100), y, str(width * 83 // 100), y, '300')
    find_control({'1 / 2'}, timeout=25)
    tap(find_control(set(), 'rinspace-photo-zoom', timeout=55))
    find_control(set(), 'rinspace-photo-reset-zoom', timeout=20)
    adb('shell', 'input', 'swipe', str(width * 78 // 100), y, str(width * 22 // 100), y, '320')
    find_control({'1 / 2'}, timeout=15)
    capture('35-native-photo-zoom')
    tap(find_control(set(), 'rinspace-photo-reset-zoom'))
    tap(find_control({'下一张', 'Next image'}))
    find_control({'2 / 2'}, timeout=25)
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    find_control(set(), f'rinspace-current-status-{original_post}')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')

    open_publication('/p/117360314370162338')
    tap(find_control(set(), 'rinspace-open-photo-117360307428272539', timeout=45))
    tap(find_control(set(), 'rinspace-photo-description'))
    find_control({'图片描述', 'Image description'}, timeout=25)
    capture('36-native-photo-description')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    find_control(set(), 'rinspace-photo-gallery')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    find_control(set(), INNER_PAGE)
    print('Android opened the selected photo, swiped through the album, zoomed and read the image description.', flush=True)


def check_tablet_rail():
    original = adb('shell', 'wm', 'density').decode()
    override = re.search(r'Override density: (\d+)', original)
    width, _height = screen_size()
    density = max(100, min(160, width * 160 // 820))
    try:
        adb('shell', 'wm', 'density', str(density))
        rail_tab = find_control(set(), 'rinspace-tab-search', timeout=35)
        if rail_tab[0] >= width / 4:
            raise RuntimeError('The wide layout did not place navigation on the left.')
        rail_home = find_control(set(), HOME_TAB)
        rail_publish = find_control(set(), PUBLISH_TAB)
        if not (rail_home[0] == rail_publish[0] == rail_tab[0] and rail_home[1] < rail_publish[1] < rail_tab[1]):
            raise RuntimeError('Publish is missing between Home and Search on the left navigation rail.')
        tap(rail_tab)
        find_control(SEARCH_FIELD)
        capture('15-tablet-navigation-rail')
        print('The wide display used the left navigation rail.', flush=True)
    finally:
        adb('shell', 'wm', 'density', override.group(1) if override else 'reset')
    tap(find_control(set(), HOME_TAB))


def check_installed_version(expected):
    info = adb('shell', 'dumpsys', 'package', APP_ID).decode()
    version = re.search(r'versionName=(\S+)', info)
    if not version or version.group(1) != expected:
        raise RuntimeError(f'Expected installed Android version {expected}')


def main(apk, check_network_retry, check_native_inner, check_native_outer):
    OUTPUT.mkdir(exist_ok=True)
    adb('shell', 'settings', 'put', 'secure', 'anr_show_background', '0')
    if os.environ.get('CHECK_ANDROID_UPGRADE') == 'true':
        adb('install', 'previous/rinspace-app-0.2.0.apk', timeout=90)
        check_installed_version('0.2.0')
    adb('install', '-r', apk, timeout=90)
    if os.environ.get('CHECK_ANDROID_UPGRADE') == 'true':
        check_installed_version(json.loads(Path('app.json').read_text())['expo']['version'])
        print('The signed Android APK upgraded the existing preview installation.', flush=True)
    adb('shell', 'am', 'start', '-W', '-n', f'{APP_ID}/.MainActivity')
    try:
        find_control(set(), INNER_PAGE)
        tap(find_control(ACCOUNT_DRAWER))
        tap(find_control(set(), 'rinspace-drawer-scan'))
        find_control(NATIVE_SIGN_IN, timeout=30)
        capture('43-native-scanner-sign-in')
        adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
        find_control(set(), INNER_PAGE)
        position = find_control(set(), HOME_TAB)
        if check_native_inner:
            check_bottom_navigation()
            tap(find_control(ACCOUNT_DRAWER))
            tap(find_control(ABOUT))
            find_control(CHECK_UPDATES)
            capture('11-native-app-updates')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), INNER_PAGE)
            post = find_control(set(), NATIVE_POST, retry_network=True)
            capture('01-inner')
            tap((screen_size()[0] // 100, post[1]))
            find_control(CONVERSATION)
            find_control(set(), 'rinspace-thread-reply-button')
            find_focused_post()
            capture('06-native-thread')
            tap(find_control(set(), 'rinspace-post-menu-'))
            find_control({'复制链接', 'Copy link'})
            capture('41-native-post-menu')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(CONVERSATION)
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), NATIVE_POST)
            tap(find_control(AUTHOR_PROFILE))
            find_control(PROFILE)
            tap(find_control(PROFILE_REPLIES, retry_network=True))
            capture('09-native-profile-replies')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), NATIVE_POST)
            check_inner_conversations()
            check_inner_photos()
            position = find_control(set(), HOME_TAB)
        else:
            capture('01-inner')
        if check_network_retry:
            retry_outer_world(position)
        else:
            tap(position)
            find_control(set(), OUTER_SECTION)
        capture('02-outer')
        if check_native_outer:
            card = find_control(set(), NATIVE_ARTICLE, retry_network=True)
            find_control(set(), 'rinspace-author-avatar-loaded', timeout=30)
            capture('17-community-cards')
            tap(card)
            find_control(ARTICLE)
            find_control(set(), ARTICLE_BODY, retry_network=True)
            capture('07-native-article')
            tap(find_control(set(), HOME_TAB))
            find_control(set(), OUTER_SECTION)
            tap(find_control(ACCOUNT_DRAWER))
            find_control(set(), 'rinspace-outer-drawer-account')
            find_control(set(), 'rinspace-drawer-outer-bookmarks')
            capture('44-outer-account-drawer')
            tap(find_control(set(), 'rinspace-drawer-outer-bookmarks'))
            find_control(set(), 'rinspace-outer-bookmarks')
            find_control(SIGN_IN)
            capture('45-outer-bookmarks')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), OUTER_SECTION)
            tap(find_control(ACCOUNT_DRAWER))
            tap(find_control(set(), 'rinspace-drawer-settings'))
            tap(find_control(set(), 'rinspace-settings-profile'))
            find_control(set(), 'rinspace-native-outer-profile')
            find_control(SIGN_IN)
            capture('46-outer-profile-from-settings')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), OUTER_SECTION)
            tap(find_control(ACCOUNT_DRAWER))
            tap(find_control(set(), 'rinspace-drawer-creator'))
            find_control(set(), 'rinspace-creator-write')
            capture('42-guest-native-creator')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), OUTER_SECTION)
            tap(find_control(ACCOUNT_DRAWER))
            tap(find_control(RECENT))
            tap(find_control(set(), 'rinspace-recent-'))
            find_control(set(), ARTICLE_BODY)
            capture('12-native-recent-reading')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            tap(find_control(set(), 'rinspace-tab-search'))
            find_control(SEARCH_FIELD)
            tap(find_control(set(), PUBLISH_TAB))
            find_control(EDITOR)
            find_control(WRITER_SIGN_IN, retry_network=True)
            capture('26-markdown-publisher')
            tap(find_control(SIGN_IN_OR_REGISTER))
            find_control(PHONE_NUMBER, timeout=45)
            capture('27-markdown-publisher-sign-in')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            try:
                find_control(SEARCH_FIELD, timeout=10)
            except RuntimeError:
                adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
                find_control(SEARCH_FIELD)
            find_control(set(), 'rinspace-browse-books')
            find_control(set(), 'rinspace-browse-tags')
            find_control(set(), 'rinspace-browse-graph')
            capture('16-outer-search-discovery')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), NATIVE_ARTICLE)
            tap(find_control(set(), OUTER_SECTION))
            tap(find_control(TAG_SECTION))
            find_control(set(), 'rinspace-outer-list-tags')
            tap(find_control(set(), HOME_TAB))
            find_control(set(), NATIVE_ARTICLE)
            tap(find_control(set(), OUTER_SECTION))
            tap(find_control(BOOK_SECTION))
            find_control(set(), 'rinspace-outer-list-books')
            tap(find_control(set(), NATIVE_ARTICLE, retry_network=True))
            find_control(set(), 'rinspace-native-book-title')
            capture('18-native-book-detail')
            tap(find_control(set(), 'rinspace-book-start'))
            find_control(set(), 'rinspace-native-book-chapter')
            capture('19-native-book-chapter')
            tap(find_control(set(), HOME_TAB))
            find_control(set(), NATIVE_ARTICLE)
            open_publication('/a/265')
            find_control(set(), ARTICLE_BODY, retry_network=True)
            find_control(set(), PUBLISHED_BODY)
            find_control({'集代数'})
            capture('20-published-article-body')
            tap(find_control(set(), 'rinspace-article-comments'))
            find_control(set(), 'rinspace-native-comments')
            tap(find_control({'回复', 'Reply'}))
            find_control(set(), 'rinspace-comment-input')
            adb('shell', 'input', 'text', 'reply-draft')
            draft_position = find_control({'reply-draft'})
            send_position = find_control(SIGN_IN)
            if max(draft_position[1], send_position[1]) >= screen_size()[1] * 0.63:
                capture('article-comment-input-obscured')
                raise RuntimeError('The comment editor or action is obscured by the Android keyboard.')
            capture('28-native-article-comments')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), 'rinspace-native-comments')
            tap(find_control(SIGN_IN))
            find_control(NATIVE_SIGN_IN, timeout=30)
            capture('44-native-comment-sign-in')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control({'reply-draft'})
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), ARTICLE_BODY)
            tap(find_control({'目录', 'Contents'}))
            tap(find_control({'集代数'}))
            find_control(set(), PUBLISHED_BODY)
            capture('23-article-contents-jump')
            tap(find_control(set(), HOME_TAB))
            find_control(set(), NATIVE_ARTICLE)
            open_publication('/books/631/read')
            find_control(set(), 'rinspace-native-book-chapter')
            find_control(set(), PUBLISHED_BODY)
            # Android can omit a WebView's text from UIAutomator even when the
            # chapter is visible. Capture the body and verify native navigation.
            find_control({'Bibliography'})
            capture('21-published-book-chapter')
            tap(find_control(set(), HOME_TAB))
            find_control(set(), NATIVE_ARTICLE)
            open_publication('/books/631')
            find_control(set(), 'rinspace-native-book-title')
            tap(find_control(set(), 'rinspace-book-comments'))
            find_control({'暂无评论', 'No comments yet'})
            find_control(set(), 'rinspace-comment-input')
            capture('29-native-book-comments')
            adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
            find_control(set(), 'rinspace-native-book-title')
            tap(find_control(set(), 'rinspace-publication-tag-11156'))
            find_control(set(), 'rinspace-native-tag-wiki')
            # WebView descendants are intermittently absent in UIAutomator dumps.
            # The named native WebView identifies the rendered wiki surface.
            find_control(set(), PUBLISHED_BODY)
            capture('22-native-tag-wiki')
            tap(find_control(set(), HOME_TAB))
            find_control(set(), NATIVE_ARTICLE)
            print('Published article, chapter, and wiki bodies displayed with native reading navigation.', flush=True)
        adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
        find_control(set(), INNER_PAGE)
        capture('03-inner-after-back')
        if check_native_inner:
            check_tablet_rail()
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
    main(
        sys.argv[1],
        os.environ.get('CHECK_NETWORK_RETRY') == 'true',
        os.environ.get('CHECK_NATIVE_INNER') == 'true',
        os.environ.get('CHECK_NATIVE_OUTER') == 'true',
    )

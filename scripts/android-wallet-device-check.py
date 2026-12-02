"""Exercise wallet and sponsorship as a guest in an exact PR APK."""
import runpy
import sys


smoke = runpy.run_path('scripts/android-smoke.py')
adb = smoke['adb']
find = smoke['find_control']
tap = smoke['tap']
capture = smoke['capture']

adb('shell', 'settings', 'put', 'secure', 'anr_show_background', '0')
adb('install', '-r', sys.argv[1], timeout=90)
smoke['check_installed_version']('0.2.17')
adb('shell', 'am', 'start', '-W', '-n', f"{smoke['APP_ID']}/.MainActivity")
try:
    find(set(), smoke['INNER_PAGE'])
    tap(find(set(), smoke['HOME_TAB']))
    find(set(), smoke['OUTER_SECTION'])
    tap(find(smoke['ACCOUNT_DRAWER']))
    tap(find(set(), 'rinspace-drawer-wallet'))
    find(set(), 'rinspace-wallet-page')
    find({'在官网查看钱包', 'Wallet on Rinspace'}, timeout=25)
    capture('43-guest-native-wallet')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    find(set(), smoke['OUTER_SECTION'])
    tap(find(smoke['ACCOUNT_DRAWER']))
    tap(find(set(), 'rinspace-drawer-sponsor'))
    find(set(), 'rinspace-sponsor-page')
    find({'登录后赞助', 'Sign in to sponsor'}, timeout=25)
    capture('44-guest-native-sponsor')
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    find(set(), smoke['OUTER_SECTION'])
    print('Wallet and sponsor opened in native routes and returned to the outer feed as a guest.', flush=True)
finally:
    capture('last-screen')

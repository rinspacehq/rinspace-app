# Rinspace App repository instructions

- This repository owns the iOS and Android application, native integrations, and mobile build and release workflows. Server behavior and product integration contracts belong to the Rinspace product repository. Live Web pages remain owned by their existing source repositories.
- The current narrow-screen website is the acceptance baseline for layouts, labels, navigation, permissions, and actions. Record browser and device evidence when changing a host behavior that affects those pages.
- Develop on a named branch. Keep runtime credentials, build artifacts, user data, and Android signing material outside source control.
- Verify the fetch and push destinations before publishing. By maintainer instruction, deliver App changes as a signed APK release by default. Publish signed APKs from an exact reviewed `main` commit with its version, checksum, and signing fingerprint.
- First-party source uses `AGPL-3.0-only`. Review third-party terms and asset permissions independently.

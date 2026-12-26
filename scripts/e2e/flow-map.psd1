# Which e2e flows a change needs (run.ps1 -Changed), and what each flow costs.
# Data only: read with Import-PowerShellDataFile. Keep it pure ASCII.
@{
  # Changed file -> flow tags. The FIRST rule whose glob matches wins, so put
  # specific paths before the folders that hold them. Globs are relative to the
  # repo root with forward slashes: '**' crosses folders, '*' stays inside one,
  # '{a,b}' is either. Tags are the ones in each flow's header (e2e/flows/*.yaml);
  # 'ALL' means the full suite, 'none' means no flow.
  # Changed flows are handled before these rules: a flow selects itself, and a
  # sub-flow in shared/ selects every flow that calls it.
  Rules = @(
    # Unit tests and generated types: no flow.
    @{ Glob = '**/*.test.{ts,tsx}'; Tags = 'none' }
    @{ Glob = 'src/lib/database.types.ts'; Tags = 'none' }

    # App-breaking: config, dependencies, navigation, store and sync, theme.
    @{ Glob = '{package.json,package-lock.json,app.json,eas.json,index.ts}'; Tags = 'ALL' }
    @{ Glob = '{babel.config.js,metro.config.js,tailwind.config.js,global.css,tsconfig.json}'; Tags = 'ALL' }
    @{ Glob = 'src/app/**/_layout.tsx'; Tags = 'ALL' }
    @{ Glob = 'src/state/{useGameStore,cache,backend,serverState,useCloudSync}.ts'; Tags = 'ALL' }
    @{ Glob = 'src/lib/supabase.ts'; Tags = 'ALL' }
    @{ Glob = 'src/theme/**'; Tags = 'ALL' }
    @{ Glob = 'src/components/ui/{TabBar,Screen,Tap,AppText,kit}.tsx'; Tags = 'ALL' }
    @{ Glob = 'e2e/flows/config.yaml'; Tags = 'ALL' }

    # What a covered screen shows when it comes back (tabs, set page, the sheets over City and Profile).
    @{ Glob = 'src/{state/useScreenStore,logic/heldStore}.ts'; Tags = 'smoke,city,recycle' }

    # Pack opening.
    @{ Glob = 'src/screens/**'; Tags = 'pack' }
    @{ Glob = 'src/app/open-pack.tsx'; Tags = 'pack' }
    @{ Glob = 'src/components/{pack,card,effects}/**'; Tags = 'pack' }
    @{ Glob = 'src/logic/{openPack,packSounds,revealFx,foilReveal,foilPayout}.ts'; Tags = 'pack' }
    @{ Glob = 'src/lib/sound.ts'; Tags = 'pack' }

    # Shop and sets (a set's items also show in the city).
    @{ Glob = 'src/app/(tabs)/shop.tsx'; Tags = 'shop' }
    @{ Glob = 'src/app/set/**'; Tags = 'shop,pack' }
    @{ Glob = 'src/data/**'; Tags = 'shop,pack,city' }
    @{ Glob = 'src/components/ui/{Carousel,GlowTag}.tsx'; Tags = 'shop' }
    @{ Glob = 'src/components/pity/**'; Tags = 'shop,pack' }
    @{ Glob = 'src/components/foil/**'; Tags = 'shop,pack,components' }

    # City.
    @{ Glob = 'src/app/(tabs)/city.tsx'; Tags = 'city' }
    @{ Glob = 'src/app/cities.tsx'; Tags = 'city' }
    @{ Glob = 'src/components/{city,items}/**'; Tags = 'city' }
    @{ Glob = 'src/logic/{depthOrder,cityGeometry,cityForest,placePreview,cardRow}.ts'; Tags = 'city' }
    @{ Glob = 'src/state/gameLogic.ts'; Tags = 'city,shop,home' }

    # Home and steps.
    @{ Glob = 'src/app/(tabs)/index.tsx'; Tags = 'home' }
    @{ Glob = 'src/components/{home,wood,mascot}/**'; Tags = 'home' }
    @{ Glob = 'src/state/{useStepTracker,stepResync}.ts'; Tags = 'home' }
    @{ Glob = 'src/logic/{dailySteps,estimates,pullRefresh,ringLap,stepsGrove,streakRewards}.ts'; Tags = 'home' }
    @{ Glob = 'src/lib/healthSteps.ts'; Tags = 'home' }
    @{ Glob = 'src/components/ui/{PullToRefresh,AnimatedCounter,ProgressRing}.tsx'; Tags = 'home' }

    # Notifications (the bell and its list).
    @{ Glob = 'src/app/notifications.tsx'; Tags = 'notifications' }
    @{ Glob = 'src/state/notifications.ts'; Tags = 'notifications' }
    @{ Glob = 'src/components/ui/NotificationBell.tsx'; Tags = 'notifications' }

    # Stats page.
    @{ Glob = 'src/app/stats.tsx'; Tags = 'stats' }
    @{ Glob = 'src/components/stats/**'; Tags = 'stats' }
    @{ Glob = 'src/{logic/stats,state/statsState}.ts'; Tags = 'stats' }

    # Pull history page.
    @{ Glob = 'src/app/pulls.tsx'; Tags = 'pack,stats' }
    @{ Glob = 'src/{logic/pulls,state/pullsState}.ts'; Tags = 'pack,stats' }

    # Recycle page (its ways in are on the City tab and Profile).
    @{ Glob = 'src/app/recycle.tsx'; Tags = 'recycle' }
    @{ Glob = 'src/components/recycle/**'; Tags = 'recycle' }
    @{ Glob = 'src/logic/recycle.ts'; Tags = 'recycle' }

    # Feedback page (01-tabs opens it, and never sends).
    @{ Glob = 'src/app/feedback.tsx'; Tags = 'feedback' }
    @{ Glob = 'src/components/feedback/**'; Tags = 'feedback' }
    @{ Glob = 'src/logic/{feedback,statusLabels}.ts'; Tags = 'feedback' }
    @{ Glob = 'src/lib/deviceInfo.ts'; Tags = 'feedback' }

    # The quiet forest on the empty states of those three pages.
    @{ Glob = 'src/components/ui/PineScene.tsx'; Tags = 'notifications,stats,recycle' }

    # The forest on the Wood popup (05 opens it) and the daily goal card.
    @{ Glob = 'src/components/ui/CardForest.tsx'; Tags = 'home' }

    # Onboarding and accounts (reminder settings show in both).
    @{ Glob = 'src/app/onboarding/**'; Tags = 'onboarding' }
    @{ Glob = 'src/components/onboarding/**'; Tags = 'onboarding' }
    @{ Glob = 'src/logic/{packFan,openingScene}.ts'; Tags = 'onboarding' }
    @{ Glob = 'assets/splash-icon.png'; Tags = 'onboarding' }
    @{ Glob = 'assets/onboarding*'; Tags = 'onboarding' }
    @{ Glob = 'assets/onboarding/**'; Tags = 'onboarding' }
    @{ Glob = 'src/app/{account/**,save-progress.tsx}'; Tags = 'onboarding,account' }
    @{ Glob = 'src/components/{account,reminders}/**'; Tags = 'onboarding,account' }
    @{ Glob = 'src/app/notification-settings.tsx'; Tags = 'onboarding,account,notifications' }
    @{ Glob = 'src/app/(tabs)/profile.tsx'; Tags = 'account,recycle' }
    @{ Glob = 'src/app/edit-name.tsx'; Tags = 'account' }

    # The e2e setup screen: every flow that gets its player from shared/setup.yaml.
    @{ Glob = 'src/{app/dev/setup.tsx,logic/testSetup.ts}'; Tags = 'setup' }

    # The UI kit gallery (dev screens) and the kit itself.
    @{ Glob = 'src/app/dev/**'; Tags = 'components' }
    @{ Glob = 'src/components/ui/**'; Tags = 'components,smoke' }

    # Anything else the app runs: the quick core.
    @{ Glob = 'src/**'; Tags = 'smoke' }
    @{ Glob = 'assets/**'; Tags = 'smoke' }
    @{ Glob = 'scripts/e2e/**'; Tags = 'smoke' }
    @{ Glob = 'supabase/migrations/**'; Tags = 'smoke' }
  )

  # Fallback seconds per flow, for flows without passing runs in
  # e2e-artifacts/*/report.xml since HistorySince: @(with other flows, alone).
  # Copied from the table in AGENTS.md section 7: update both together. 08 has no
  # passing run alone yet, and 01 none since it got slower (2026-12-25), so they
  # repeat their time with other flows.
  # HistorySince: #248 moved ten flows to the setup screen and was merged at
  # 11:35 that day. Runs from earlier that day timed the old flows.
  HistorySince = '2026-12-24 11:35'
  Seconds = @{
    '00-reset'           = @(40, 63)
    '11-notifications'   = @(50, 108)
    '01-tabs'            = @(67, 67)
    '12-pull-to-refresh' = @(45, 50)
    '02-steps'           = @(18, 83)
    '03-buy-and-open'    = @(87, 96)
    '04-city-place'      = @(85, 89)
    '05-persistence'     = @(133, 140)
    '08-city-top-view'   = @(68, 68)
    '09-all-packs'       = @(132, 140)
    '10-cities'          = @(90, 97)
    '13-stats'           = @(85, 91)
    '15-pulls'           = @(43, 53)
    '16-recycle'         = @(75, 76)
    '06-components'      = @(155, 157)
    '07-onboarding'      = @(205, 192)
    '14-city-expand'     = @(59, 66)
    '17-delete-account'  = @(90, 96)
  }

  # Added to every run: from the start of the guest check to the first flow, and
  # what an Expo Go restart adds. Medians of 122 runs since 2026-12-12 (AGENTS.md
  # section 7).
  SetupSeconds   = 70
  RestartSeconds = 45
}

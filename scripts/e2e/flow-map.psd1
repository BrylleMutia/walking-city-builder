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

    # Pack opening.
    @{ Glob = 'src/screens/**'; Tags = 'pack' }
    @{ Glob = 'src/app/open-pack.tsx'; Tags = 'pack' }
    @{ Glob = 'src/components/{pack,card,effects}/**'; Tags = 'pack' }
    @{ Glob = 'src/logic/{openPack,revealFx}.ts'; Tags = 'pack' }
    @{ Glob = 'src/lib/sound.ts'; Tags = 'pack' }

    # Shop and sets (a set's items also show in the city).
    @{ Glob = 'src/app/(tabs)/shop.tsx'; Tags = 'shop' }
    @{ Glob = 'src/app/set/**'; Tags = 'shop,pack' }
    @{ Glob = 'src/data/**'; Tags = 'shop,pack,city' }
    @{ Glob = 'src/components/ui/{Carousel,GlowTag}.tsx'; Tags = 'shop' }
    @{ Glob = 'src/components/pity/**'; Tags = 'shop,pack' }

    # City.
    @{ Glob = 'src/app/(tabs)/city.tsx'; Tags = 'city' }
    @{ Glob = 'src/app/cities.tsx'; Tags = 'city' }
    @{ Glob = 'src/components/{city,items}/**'; Tags = 'city' }
    @{ Glob = 'src/logic/depthOrder.ts'; Tags = 'city' }
    @{ Glob = 'src/state/gameLogic.ts'; Tags = 'city,shop,home' }

    # Home and steps.
    @{ Glob = 'src/app/(tabs)/index.tsx'; Tags = 'home' }
    @{ Glob = 'src/components/{home,wood,mascot}/**'; Tags = 'home' }
    @{ Glob = 'src/state/{useStepTracker,stepResync}.ts'; Tags = 'home' }
    @{ Glob = 'src/logic/{dailySteps,pullRefresh}.ts'; Tags = 'home' }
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

    # Onboarding and accounts (reminder settings show in both).
    @{ Glob = 'src/app/onboarding/**'; Tags = 'onboarding' }
    @{ Glob = 'src/components/onboarding/**'; Tags = 'onboarding' }
    @{ Glob = 'assets/onboarding*'; Tags = 'onboarding' }
    @{ Glob = 'assets/onboarding/**'; Tags = 'onboarding' }
    @{ Glob = 'src/app/{account/**,save-progress.tsx}'; Tags = 'onboarding,account' }
    @{ Glob = 'src/components/{account,reminders}/**'; Tags = 'onboarding,account' }
    @{ Glob = 'src/app/notification-settings.tsx'; Tags = 'onboarding,account,notifications' }
    @{ Glob = 'src/app/(tabs)/profile.tsx'; Tags = 'account' }
    @{ Glob = 'src/app/edit-name.tsx'; Tags = 'account' }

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
  # e2e-artifacts/*/report.xml since HistorySince: @(in the suite, alone).
  # 'Alone' is the slower of the two "alone" columns. Copied from the table in
  # AGENTS.md section 7: update both together.
  HistorySince = '2026-12-05'
  Seconds = @{
    '00-reset'           = @(40, 63)
    '11-notifications'   = @(50, 70)
    '01-tabs'            = @(35, 45)
    '12-pull-to-refresh' = @(45, 50)
    '02-steps'           = @(18, 83)
    '03-buy-and-open'    = @(76, 107)
    '04-city-place'      = @(38, 84)
    '05-persistence'     = @(78, 129)
    '08-city-top-view'   = @(43, 95)
    '09-all-packs'       = @(141, 116)
    '10-cities'          = @(139, 163)
    '13-stats'           = @(100, 131)
    '15-pulls'           = @(182, 163)
    '06-components'      = @(99, 101)
    '07-onboarding'      = @(137, 192)
    '14-city-expand'     = @(200, 215)
  }

  # Added to every run: emulator check, Metro, Expo Go (AGENTS.md section 7).
  SetupSeconds   = 20
  RestartSeconds = 60
}

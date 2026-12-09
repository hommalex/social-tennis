const TabSelection = {
    props: ['data', 'selected', 'dialog', 'tournamentMode'],
	emits: ['update-selected', 'save-new-player', 'edit-player', 'substitute-player', 'finalize-session', 'delete-player', 'update-checked-in', 'update-wtn', 'update-team-size'],
    setup(props, { emit }) {
        const { ref, computed } = Vue; 
        
        const searchQuery = ref("");
        const showDropdown = ref(false);

        // Form vars
        const newPlayerGender = ref("Male");
        const newPlayerLevel = ref("B");
		const allActivePlayerIds = ref(new Set());
        
        // Editing State
        const editingId = ref(null);
        const editName = ref("");
        const editGender = ref("");
        const editLevel = ref("");

        // --- Switching State ---
        const switchingPlayer = ref(null);

        // --- Quick Level Popup State ---
        const levelPopupId = ref(null);

        const toggleLevelPopup = (playerId) => {
            levelPopupId.value = levelPopupId.value === playerId ? null : playerId;
        };

        const setLevel = (player, level) => {
            if (player.level !== level) {
                emit('edit-player', {
                    id: player.id,
                    name: player.name,
                    gender: player.gender,
                    level: level
                });
            }
            levelPopupId.value = null;
        };
		
		// --- Level Guide Popup ---
        const showLevelGuide = ref(false);

		// --- Flash State ---
        const lastAddedId = ref(null);

        const triggerFlash = (id) => {
            lastAddedId.value = id;
            setTimeout(() => {
                lastAddedId.value = null;
            }, 2000); // 2 seconds
        };

        // Filter logic
        const filteredPlayers = computed(() => {
            if (!searchQuery.value) return [];
            if (!props.data || !props.data.players) return [];

            const query = searchQuery.value.toLowerCase();
            return props.data.players.filter(p =>
                p.name.toLowerCase().includes(query)
            );
        });

        // Player classes, best first. Social mode and teams of 6 use A-C; teams
        // of 8 add D, so each class fills one pair slot (1M + 1F) per team.
        const ALL_LEVELS = [
            { level: 'A', color: 'success',   icon: 'bi-battery-full', label: 'Expert' },
            { level: 'B', color: 'info',      icon: 'bi-battery-half', label: 'Intermediate' },
            { level: 'C', color: 'secondary', icon: 'bi-battery',      label: 'Beginner' },
            { level: 'D', color: 'danger',    icon: 'bi-battery',      label: 'Novice' },
        ];

        // Team tournament format, kept with the tournament: 6 or 8 per team.
        const teamSize = computed(() => props.data?.tournament?.teamSize === 8 ? 8 : 6);
        const levelOptions = computed(() =>
            ALL_LEVELS.slice(0, props.tournamentMode && teamSize.value === 8 ? 4 : 3));

        // The class a player counts as here: unset is B, and D counts as C
        // wherever only three classes are in use.
        const shownLevel = (p) => {
            const lvl = p?.level || 'B';
            return levelOptions.value.some(o => o.level === lvl) ? lvl : 'C';
        };
        const levelInfo = (lvl) => ALL_LEVELS.find(o => o.level === lvl) || ALL_LEVELS[1];

        const setTeamSize = async (size) => {
            if (size === teamSize.value) return;
            const t = props.data?.tournament || {};
            const games = t.games || [];
            if (games.some(r => (r.games || []).some(g => g.status === 'finished'))) {
                props.dialog.alert('Format Locked', 'Matches have already been scored. Finalize or reset the tournament before changing the team format.');
                return;
            }
            if ((t.teams || []).length || games.length) {
                const ok = await props.dialog.confirm('Change Team Format',
                    'Teams and matches were made for the current format and will be cleared. Continue?');
                if (!ok) return;
            }
            emit('update-team-size', size);
        };

        // Class x gender breakdown for the selected list header
        const levelCounts = computed(() => {
            const counts = {};
            levelOptions.value.forEach(o => { counts[o.level] = { M: 0, F: 0 }; });
            props.selected.forEach(p => {
                counts[shownLevel(p)][p.gender === 'Female' ? 'F' : 'M']++;
            });
            return counts;
        });

        // Display order of the selected list (view only; the saved order is untouched)
        const SORT_KEY = 'ntc-selected-sort';
        let savedSort = null;
        try { savedSort = localStorage.getItem(SORT_KEY); } catch (e) {}
        const sortBy = ref(['name', 'gender', 'level'].includes(savedSort) ? savedSort : 'name');
        const setSort = (key) => {
            sortBy.value = key;
            try { localStorage.setItem(SORT_KEY, key); } catch (e) {}
        };
        const sortedSelected = computed(() => {
            const byName = (a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
            const genderRank = p => (p.gender === 'Female' ? 1 : 0);
            const levelRank = p => 'ABCD'.indexOf(shownLevel(p));
            const list = [...props.selected];
            if (sortBy.value === 'gender') {
                list.sort((a, b) => genderRank(a) - genderRank(b) || levelRank(a) - levelRank(b) || byName(a, b));
            } else if (sortBy.value === 'level') {
                list.sort((a, b) => levelRank(a) - levelRank(b) || genderRank(a) - genderRank(b) || byName(a, b));
            } else {
                list.sort(byName);
            }
            return list;
        });

        // Tournament check-in: tick players off as they arrive. Only needed until
        // every Round 1 game has started; after that the boxes are hidden.
        const checkedInIds = computed(() => new Set(props.data?.tournament?.checkedIn || []));
        const checkInOpen = computed(() => {
            if (!props.tournamentMode) return false;
            const round1 = (props.data?.tournament?.games || [])[0];
            return !round1 || (round1.games || []).some(g => g.status === 'awaiting');
        });
        const presentCount = computed(() =>
            props.selected.filter(p => checkedInIds.value.has(p.id)).length);
        const toggleCheckIn = (playerId) => {
            const ids = new Set(checkedInIds.value);
            if (ids.has(playerId)) ids.delete(playerId); else ids.add(playerId);
            emit('update-checked-in', [...ids]);
        };

        const levelBadges = computed(() =>
            levelOptions.value.map(o => ({ ...o, cls: 'bg-' + o.color })));

        const isAlreadySelected = (playerId) => {
            return props.selected.some(sel => sel.id === playerId);
        };

        // 1. SELECT LOGIC (Handles both Add and Switch)
        const selectPlayer = async (player) => {
            if (switchingPlayer.value) {
                // SWITCH MODE
                const confirmed = await props.dialog.confirm(
                    'Confirm Replacement',
                    `Replace ${switchingPlayer.value.name} with ${player.name}?`
                );
                
                if(confirmed) {
                    emit('substitute-player', { oldId: switchingPlayer.value.id, newPlayer: player });
                    cancelSwitch();
                }
            } else {
                // NORMAL ADD MODE
				
				if (props.data.current.games.length > 0) {
					props.dialog.alert("Adding players", "The matches have already been genenrated. You need reset the matches in order for this player to included in the matches.");
				}
				
                const isFirst = props.selected.length === 0;
                const newList = [player, ...props.selected];
                emit('update-selected', newList);
				triggerFlash(player.id);
                if (isFirst) showLevelGuide.value = true;
            }
            searchQuery.value = "";
            showDropdown.value = false;
        };
		
		
		 const getAllActivePlayerIds = () => {
            const currentActive = new Set();
			const rounds = props.data?.current?.games;
            if (rounds) {
				rounds.forEach(round => {
                    if (round.games) {
                        round.games.forEach(game => {
							if (game.pairA.p1) currentActive.add(game.pairA.p1.id);
							if (game.pairA.p2) currentActive.add(game.pairA.p2.id);
							if (game.pairB.p1) currentActive.add(game.pairB.p1.id);
							if (game.pairB.p2) currentActive.add(game.pairB.p2.id);
                        });
                    }
                });
            }
            allActivePlayerIds.value = currentActive;
        };

        const removePlayer = async (playerId) => {
			
			getAllActivePlayerIds();
			
			const playerIsActive = allActivePlayerIds.value.has(playerId);
			
			if (playerIsActive) {
				props.dialog.alert("Player is active", "Player is already playing. It cannot be deleted. Try to switch player or reset the matches.");
                return;
			} else {
				const confirmed = await props.dialog.confirm(
                    'Confirm Delete',
                    `Are you sure you want delete this player?`
                );
				
				if (!confirmed) return;
			}
			const newList = props.selected.filter(p => p.id !== playerId);
			emit('update-selected', newList);
        };
        
        // Editing Functions
        const startEditing = (player) => {
            editingId.value = player.id;
            editName.value = player.name;
            editGender.value = player.gender || 'Male';
            editLevel.value = shownLevel(player);
        };

        const cancelEdit = () => {
            editingId.value = null;
            editName.value = "";
            editGender.value = "";
            editLevel.value = "";
        };
        
        const saveEdit = () => {
            if(!editName.value.trim()) {
                props.dialog.alert("Validation", "Name cannot be empty");
                return;
            }
            
            emit('edit-player', {
                id: editingId.value,
                name: editName.value,
                gender: editGender.value,
                level: editLevel.value
            });
            cancelEdit();
        };
		
		const deletePlayer = async (id) => {
            const confirmed = await props.dialog.confirm(
                'Permanently Delete Player',
                'Are you sure you want to permanently delete this player from the database? This cannot be undone.'
            );
            
            if (confirmed) {
                emit('delete-player', id);
                cancelEdit();
            }
        };

        // --- Switch Initiator ---
        const switchPlayer = (player) => {
            switchingPlayer.value = player;
            searchQuery.value = ""; // Clear search
            // Scroll to top to see search bar
            window.scrollTo({ top: 0, behavior: 'smooth' });
        };

        const cancelSwitch = () => {
            switchingPlayer.value = null;
            searchQuery.value = "";
        };

        // 2. CREATE LOGIC (Handles both Add and Switch)
        const createPlayer = () => {
            const generateHashId = () => Math.random().toString(36).slice(2, 14);

            const newPlayer = {
                id: generateHashId(),
                name: searchQuery.value,
                gender: newPlayerGender.value,
                level: newPlayerLevel.value
            };
            
            // Always save the new player to database
            emit('save-new-player', newPlayer);
            
            if (switchingPlayer.value) {
                // SWITCH MODE
                emit('substitute-player', { 
                    oldId: switchingPlayer.value.id, 
                    newPlayer: newPlayer 
                });
                cancelSwitch();
            } else {
				
				if (props.data.current.games.length > 0) {
					props.dialog.alert("Adding players", "The matches have already been genenrated. You need reset the matches in order for this player to included in the matches.");
				}
				
                // NORMAL ADD MODE
                const isFirst = props.selected.length === 0;
                const newList = [newPlayer, ...props.selected];
                setTimeout(() => emit('update-selected', newList), 1000);
				triggerFlash(newPlayer.id);
                if (isFirst) showLevelGuide.value = true;
            }
            
            searchQuery.value = "";
            showDropdown.value = false;
            newPlayerLevel.value = "B";
        };

		const resetAll = async () => {
            const confirmed = await props.dialog.confirm(
                'Finalize Session',
                'This will calculate player stats, update their club numbers, and clear the current list. Are you sure?'
            );
            
            if(!confirmed) return;

            // 1. Get Game Settings
            const roundsData = props.data?.current?.games || [];

            // 2. Calculate Totals for the session
            const sessionScores = {};
            const sessionGamesPlayed = {}; // Track actual games played per player

            roundsData.forEach(round => {
                if(round.games) {
                    round.games.forEach(game => {
                        if(game.status === 'finished') {
                            const addStats = (pid, score) => {
                                if(!sessionScores[pid]) sessionScores[pid] = 0;
                                if(!sessionGamesPlayed[pid]) sessionGamesPlayed[pid] = 0;
                                
                                sessionScores[pid] += (score || 0);
                                sessionGamesPlayed[pid] += 1; // Increment count for this player
                            };

                            addStats(game.pairA.p1.id, game.scoreA);
                            if (game.pairA.p2) addStats(game.pairA.p2.id, game.scoreA);
                            
                            addStats(game.pairB.p1.id, game.scoreB);
                            if (game.pairB.p2) addStats(game.pairB.p2.id, game.scoreB);
                        }
                    });
                }
            });

            // 2b. Move each player's club number from this session's scores. Done
            //     before the classes below are reassigned, so a first-timer's
            //     starting number comes from the class they played in.
            ClubNumber.applySession(roundsData, props.data?.players || []);

            // 3. Rank players who actually played by their session score (the final table)
            //    and split them into equal groups, one per class in use, to reassign
            //    their level: thirds A/B/C, or quarters A/B/C/D for teams of 8.
            const ranked = props.selected
                .filter(p => (sessionGamesPlayed[p.id] || 0) > 0)
                .sort((a, b) => (sessionScores[b.id] || 0) - (sessionScores[a.id] || 0));

            const total = ranked.length;
            const classes = levelOptions.value.map(o => o.level);
            ranked.forEach((p, index) => {
                p.level = classes[Math.floor((index / total) * classes.length)];
            });

            // 4. Emit event to Parent to save everything and clear selection
            emit('finalize-session');
        };


        // --- Spond Import ---
        const spondBusy = ref(false);
        const spondStatus = ref("");
        const showSpondLogin = ref(false);
        const spondEmail = ref("");
        const spondPassword = ref("");
        const spond2faCode = ref("");
        const spond2faToken = ref(null);
        const spondEvents = ref([]);
        const showSpondPicker = ref(false);

        const normalizeName = (name) => (name || "")
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "")   // strip accents
            .toLowerCase().replace(/\s+/g, " ").trim();

        const closeSpondLogin = () => {
            showSpondLogin.value = false;
            spondEmail.value = "";
            spondPassword.value = "";
            spond2faCode.value = "";
            spond2faToken.value = null;
        };

        // Entry point for the button.
        const importFromSpond = async () => {
            if (!SpondClient.isConfigured()) {
                props.dialog.alert("Spond not set up",
                    "The relay URL is missing. Set RELAY_URL in assets/js/spond.js to your deployed Cloudflare Worker URL.");
                return;
            }
            if (!SpondClient.hasToken() || SpondClient.tokenLooksExpired()) {
                showSpondLogin.value = true;
                return;
            }
            await loadSpondEvents();
        };

        const loadSpondEvents = async () => {
            spondBusy.value = true;
            spondStatus.value = "Fetching events from Spond...";
            try {
                const events = await SpondClient.getUpcomingEvents();
                if (!events.length) {
                    props.dialog.alert("Nothing found", "Spond returned no upcoming events for your account.");
                    return;
                }
                // Always let the user pick, even with a single event — you import
                // ~30 min before the session and must be sure it is the right one.
                spondEvents.value = events;
                showSpondPicker.value = true;
            } catch (err) {
                if (err instanceof SpondClient.AuthError) {
                    showSpondLogin.value = true;
                } else {
                    props.dialog.alert("Spond error", err.message || String(err));
                }
            } finally {
                spondBusy.value = false;
                spondStatus.value = "";
            }
        };

        // Past events: needed to test against a session that already has attendees,
        // and to re-import one after the fact.
        const loadPastSpondEvents = async () => {
            spondBusy.value = true;
            try {
                const events = await SpondClient.getPastEvents();
                if (!events.length) {
                    props.dialog.alert("Nothing found", "Spond returned no recent past events.");
                    return;
                }
                spondEvents.value = events;
                showSpondPicker.value = true;
            } catch (err) {
                if (err instanceof SpondClient.AuthError) showSpondLogin.value = true;
                else props.dialog.alert("Spond error", err.message || String(err));
            } finally {
                spondBusy.value = false;
            }
        };

        const chooseSpondEvent = async (event) => {
            showSpondPicker.value = false;
            await applySpondEvent(event);
        };

        // New arrivals from Spond need a gender and class before they are useful
        // for match generation, so they are prompted for right after the import.
        const showNewPlayerPrompt = ref(false);
        const newPlayerRows = ref([]);

        const newPlayersReady = computed(() => newPlayerRows.value.every(r => r.gender && r.level));

        const saveNewPlayerDetails = () => {
            newPlayerRows.value.forEach(r => {
                emit("edit-player", { id: r.id, name: r.name, gender: r.gender, level: r.level });
            });
            showNewPlayerPrompt.value = false;
            newPlayerRows.value = [];
        };

        const dismissNewPlayerPrompt = () => {
            showNewPlayerPrompt.value = false;
            newPlayerRows.value = [];
        };

        // Import attendees straight in. Players carry the Spond member id they came
        // from, so this resolves by id — spelling can never cause a mismatch.
        const applySpondEvent = async (event) => {
            console.log("[Spond] raw event:", event);

            const attendees = SpondClient.acceptedAttendees(event);
            if (!attendees.length) {
                props.dialog.alert("No attendees", "Nobody has accepted this event yet.");
                return;
            }

            if (props.data.current.games.length > 0) {
                props.dialog.alert("Adding players",
                    "The matches have already been genenrated. You need reset the matches in order for these players to included in the matches.");
            }

            const players = (props.data && props.data.players) || [];
            const bySpondId = new Map(players.filter(p => p.spondId).map(p => [p.spondId, p]));
            const generateHashId = () => Math.random().toString(36).slice(2, 14);

            const newList = [...props.selected];
            const created = [];
            const createdPlayers = [];
            const nameless = [];
            let added = 0, alreadyIn = 0;

            attendees.forEach(att => {
                let player = bySpondId.get(att.spondId);

                if (!player) {
                    if (!att.name) { nameless.push(att.spondId); return; }
                    // Joined the Spond group after the last import.
                    player = { id: generateHashId(), spondId: att.spondId, name: att.name, level: "B" };
                    emit("save-new-player", player);
                    bySpondId.set(att.spondId, player);
                    created.push(player.name);
                    createdPlayers.push(player);
                }

                if (newList.some(p => p.id === player.id)) { alreadyIn++; return; }
                newList.push(player);
                added++;
            });

            if (added) emit("update-selected", newList);

            const lines = [`${added} player(s) added from "${event.heading || "event"}".`];
            if (created.length) lines.push(`New from Spond: ${created.join(", ")}.`);
            if (alreadyIn) lines.push(`${alreadyIn} were already in the list.`);
            if (nameless.length) {
                lines.push(`${nameless.length} attendee(s) could not be identified — see the browser console.`);
                console.warn("[Spond] attendees with no name in payload:", nameless);
            }
            await props.dialog.alert("Spond import", lines.join(" "));

            if (createdPlayers.length) {
                newPlayerRows.value = createdPlayers.map(p => ({
                    id: p.id, name: p.name, gender: null, level: p.level || "B"
                }));
                showNewPlayerPrompt.value = true;
            }
        };

        const doSpondLogin = async () => {
            if (!spondEmail.value.trim() || !spondPassword.value) {
                props.dialog.alert("Validation", "Enter your Spond email and password.");
                return;
            }
            spondBusy.value = true;
            spondStatus.value = "Signing in to Spond...";
            try {
                const result = await SpondClient.login(spondEmail.value, spondPassword.value);
                if (result.needs2fa) {
                    spond2faToken.value = result.token;
                    spondPassword.value = "";
                    spondStatus.value = "";
                    return; // modal switches to the code step
                }
                closeSpondLogin();
                await loadSpondEvents();
            } catch (err) {
                props.dialog.alert("Sign-in failed", err.message || String(err));
            } finally {
                spondBusy.value = false;
                spondStatus.value = "";
            }
        };

        const doSpond2fa = async () => {
            spondBusy.value = true;
            try {
                await SpondClient.verify2fa(spond2faToken.value, spond2faCode.value);
                closeSpondLogin();
                await loadSpondEvents();
            } catch (err) {
                props.dialog.alert("Verification failed", err.message || String(err));
            } finally {
                spondBusy.value = false;
            }
        };

        const signOutOfSpond = () => {
            SpondClient.clearSession();
            props.dialog.alert("Spond", "Signed out of Spond on this device.");
        };

        // --- World Tennis Number ---
        // Link once (search by name, pick the right person), then refresh every
        // linked player in one go. The WTN tennisID is stored as player.wtnId.
        const wtnLinking = ref(null);       // player being linked, or null
        const wtnTerm = ref("");
        const wtnNationality = ref("IRL");
        const wtnRatedOnly = ref(true);
        const wtnResults = ref([]);
        const wtnTotal = ref(0);
        const wtnSearching = ref(false);
        const wtnSearched = ref(false);
        const wtnRefreshing = ref(false);

        const runWtnSearch = async () => {
            if (wtnTerm.value.trim().length < 2) return;
            wtnSearching.value = true;
            try {
                const { total, people } = await WtnClient.search(wtnTerm.value, {
                    nationality: wtnNationality.value,
                    ratedOnly: wtnRatedOnly.value,
                });
                wtnResults.value = people;
                wtnTotal.value = total;
                wtnSearched.value = true;
            } catch (err) {
                props.dialog.alert("WTN search failed", err.message || String(err));
            } finally {
                wtnSearching.value = false;
            }
        };

        const openWtnLink = (player) => {
            wtnLinking.value = player;
            wtnTerm.value = player.name || "";
            wtnResults.value = [];
            wtnTotal.value = 0;
            wtnSearched.value = false;
            runWtnSearch();
        };

        const closeWtnLink = () => { wtnLinking.value = null; };

        const chooseWtnPerson = (person) => {
            emit('update-wtn', [{
                id: wtnLinking.value.id,
                wtnId: person.tennisId,
                wtnName: person.name,
                wtn: person.wtn,
            }]);
            closeWtnLink();
        };

        const unlinkWtn = async (player) => {
            const ok = await props.dialog.confirm('Unlink WTN',
                `Remove the World Tennis Number link from ${player.name}?`);
            if (ok) emit('update-wtn', [{ id: player.id, wtnId: null }]);
        };

        // Re-reads every linked player in the database, not just tonight's list.
        const refreshWtn = async () => {
            const linked = ((props.data && props.data.players) || []).filter(p => p.wtnId);
            if (!linked.length) {
                props.dialog.alert("No players linked",
                    "Link players first: tap the pen next to a player, then \"Link WTN\".");
                return;
            }
            wtnRefreshing.value = true;
            try {
                const byId = await WtnClient.getMany(linked.map(p => p.wtnId));
                const updates = [];
                const missing = [];
                let changed = 0;
                linked.forEach(p => {
                    const rec = byId.get(p.wtnId);
                    if (!rec) { missing.push(p.name); return; }
                    if (!p.wtn || p.wtn.singles !== rec.singles || p.wtn.doubles !== rec.doubles) changed++;
                    updates.push({ id: p.id, wtnId: p.wtnId, wtn: rec });
                });
                if (updates.length) emit('update-wtn', updates);
                const lines = [`Checked ${linked.length} linked player(s): ${changed} WTN changed.`];
                if (missing.length) lines.push(`No WTN returned for: ${missing.join(", ")} (kept their last value).`);
                props.dialog.alert("WTN refreshed", lines.join(" "));
            } catch (err) {
                props.dialog.alert("WTN refresh failed", err.message || String(err));
            } finally {
                wtnRefreshing.value = false;
            }
        };

        // Club number tooltip. No games yet means it is still the starting number.
        const clubTitle = (p) => p.clubGames
            ? `Club number from ${p.clubGames} scored game(s). Lower is better.`
            : `* Starting number (${p.wtn && (p.wtn.doubles ?? p.wtn.singles) != null ? 'from WTN' : 'from class ' + (p.level || 'B')}): ` +
              `it moves once their scored games are finalized. Lower is better.`;

        const wtnTitle = (p) => {
            const w = p.wtn || {};
            const conf = c => (typeof c === 'number' ? ` (confidence ${c}%)` : '');
            return `World Tennis Number - lower is better\n` +
                `Singles ${WtnClient.format(w.singles)}${conf(w.singlesConfidence)}\n` +
                `Doubles ${WtnClient.format(w.doubles)}${conf(w.doublesConfidence)}\n` +
                `ID ${p.wtnId}` + (w.checkedAt ? ` - checked ${w.checkedAt}` : '');
        };

        return {
            wtnLinking, wtnTerm, wtnNationality, wtnRatedOnly, wtnResults, wtnTotal,
            wtnSearching, wtnSearched, wtnRefreshing,
            runWtnSearch, openWtnLink, closeWtnLink, chooseWtnPerson, unlinkWtn, refreshWtn, wtnTitle,
            WtnClient, ClubNumber, clubTitle,
            searchQuery,
            showDropdown,
            filteredPlayers,
            levelCounts,
            levelBadges,
            levelOptions,
            shownLevel,
            levelInfo,
            teamSize,
            setTeamSize,
            checkedInIds,
            checkInOpen,
            presentCount,
            toggleCheckIn,
            sortBy,
            setSort,
            sortedSelected,
            newPlayerGender,
            newPlayerLevel,
            editingId,
            editName,
            editGender,
            editLevel,
            selectPlayer,
            removePlayer,
            createPlayer,
            resetAll,
            switchPlayer,
            startEditing,
            cancelEdit,
            saveEdit,
            switchingPlayer,
            cancelSwitch,
			lastAddedId,
			deletePlayer,
			isAlreadySelected,
			levelPopupId,
			toggleLevelPopup,
			setLevel,
			showLevelGuide,
			spondBusy,
			spondStatus,
			showSpondLogin,
			spondEmail,
			spondPassword,
			spond2faCode,
			spond2faToken,
			spondEvents,
			showSpondPicker,
			importFromSpond,
			chooseSpondEvent,
			doSpondLogin,
			doSpond2fa,
			closeSpondLogin,
			signOutOfSpond,
			showNewPlayerPrompt,
			newPlayerRows,
			newPlayersReady,
			saveNewPlayerDetails,
			dismissNewPlayerPrompt,
			loadPastSpondEvents,
			SpondClient
        };
    },
    template: `
        <div>
            <div class="d-flex justify-content-between align-items-center mb-3">
                <h4 class="card-title mb-0" :class="tournamentMode ? 'text-success' : 'text-primary'">Select Players</h4>
                <div class="d-flex gap-2">
                    <button class="btn btn-sm btn-outline-success" @click="importFromSpond" :disabled="spondBusy" title="Import tonight's attendees from Spond">
                        <span v-if="spondBusy" class="spinner-border spinner-border-sm me-1" role="status"></span>
                        <i v-else class="bi bi-cloud-download"></i>
                        {{ spondBusy ? 'Loading...' : 'Import from Spond' }}
                    </button>
                    <button class="btn btn-sm btn-outline-primary" @click="refreshWtn" :disabled="wtnRefreshing" title="Re-read the World Tennis Number of every linked player">
                        <span v-if="wtnRefreshing" class="spinner-border spinner-border-sm me-1" role="status"></span>
                        <i v-else class="bi bi-arrow-repeat"></i>
                        {{ wtnRefreshing ? 'Refreshing...' : 'Refresh WTN' }}
                    </button>
                    <button v-if="selected.length > 0" class="btn btn-sm btn-outline-danger" @click="resetAll">
                        <i class="bi bi-trash"></i> Reset All
                    </button>
                </div>
            </div>
            
            <div v-if="tournamentMode" class="d-flex flex-wrap align-items-center gap-2 mb-3">
                <span class="fw-bold">Team format:</span>
                <div class="btn-group btn-group-sm" role="group" aria-label="Team format">
                    <button type="button" class="btn" :class="teamSize === 6 ? 'btn-success' : 'btn-outline-success'" @click="setTeamSize(6)">
                        Teams of 6 <span class="small">(3M + 3F) · 3 rounds</span>
                    </button>
                    <button type="button" class="btn" :class="teamSize === 8 ? 'btn-success' : 'btn-outline-success'" @click="setTeamSize(8)">
                        Teams of 8 <span class="small">(4M + 4F) · 4 rounds</span>
                    </button>
                </div>
            </div>

            <div v-if="switchingPlayer" class="alert alert-warning d-flex justify-content-between align-items-center">
                <span>
                    <i class="bi bi-arrow-left-right"></i> 
                    Replacing <strong>{{ switchingPlayer.name }}</strong>. 
                    Select or Create the new player below.
                </span>
                <button class="btn btn-sm btn-close" @click="cancelSwitch"></button>
            </div>

            <div class="position-relative mb-4">
                <label class="form-label" v-if="!switchingPlayer">Search or Add Player</label>
                <label class="form-label text-warning fw-bold" v-else>Search Replacement for {{ switchingPlayer.name }}</label>
                
                <div class="input-group">
                    <span class="input-group-text" :class="switchingPlayer ? 'bg-warning text-dark' : ''">
                        <i class="bi bi-search"></i>
                    </span>
                    <input 
                        type="text" 
                        class="form-control" 
                        :class="switchingPlayer ? 'border-warning' : ''"
                        placeholder="Type player name..." 
                        v-model="searchQuery"
                        maxlength="25"
                        @focus="showDropdown = true"
                        @blur="setTimeout(() => showDropdown = false, 200)"
                    >
                </div>
                <small v-if="selected.length > 0" class="form-text text-muted"> 
                    <template v-if="tournamentMode && teamSize === 8">Aim for an equal number of Class A, Class B, Class C, and Class D players. (e.g., 8 Class A, 8 Class B, 8 Class C, 8 Class D).</template><template v-else-if="tournamentMode">Aim for an equal number of Class A, Class B, and Class C players. (e.g., 8 Class A, 8 Class B, 8 Class C).</template><template v-else>Aim for roughly 25% Class A, 50% Class B, and 25% Class C players. (e.g., 5 Class A, 10 Class B, 5 Class C).</template>
                </small>

                <ul class="list-group autocomplete-list" v-if="showDropdown && filteredPlayers.length > 0">
                    <li
                        v-for="player in filteredPlayers"
                        :key="player.id"
                        class="list-group-item autocomplete-item d-flex justify-content-between align-items-center"
                        :class="{ 'list-group-item-danger': isAlreadySelected(player.id) && !switchingPlayer }"
                        :style="isAlreadySelected(player.id) && !switchingPlayer ? 'cursor: default;' : ''"
                        @click="!(isAlreadySelected(player.id) && !switchingPlayer) && selectPlayer(player)"
                    >
                        {{ player.name }}
                        <span v-if="isAlreadySelected(player.id) && !switchingPlayer" class="badge rounded-pill bg-success">
                            Already Added
                        </span>
                        <span v-else class="badge rounded-pill" :class="switchingPlayer ? 'bg-warning text-dark' : 'bg-secondary'">
                            {{ switchingPlayer ? 'Switch' : 'Select' }}
                        </span>
                    </li>
                </ul>

                <div v-if="searchQuery.length >= 3 && filteredPlayers.length === 0" class="card mt-2 bg-light border-success">
                    <div class="card-body py-2">
                        <h6 class="card-subtitle mb-2 text-success">
                            <i class="bi bi-person-plus-fill"></i> New Player: <strong>{{ searchQuery }}</strong>
                        </h6>
                        <div class="row g-2 align-items-center">
                            <div class="col-md-4">
                                <select class="form-select form-select-sm" v-model="newPlayerGender">
                                    <option value="Male">Male</option>
                                    <option value="Female">Female</option>
                                </select>
                            </div>
                            <div class="col-md-4">
                                <select class="form-select form-select-sm" v-model="newPlayerLevel">
                                    <option v-for="o in levelOptions" :key="o.level" :value="o.level">Class {{ o.level }} ({{ o.label }})</option>
                                </select>
                            </div>
                            <div class="col-md-4">
                                <button class="btn btn-sm btn-success w-100" @click="createPlayer">
                                    <i class="bi bi-check-lg"></i> {{ switchingPlayer ? 'Create & Switch' : 'Create & Add' }}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div v-if="selected.length > 0">
                <h5 class="text-secondary border-bottom pb-2 d-flex flex-wrap align-items-center gap-2">
                    <span>Selected Players ({{ selected.length }})</span>
                    <span v-if="checkInOpen" class="badge rounded-pill"
                          :class="presentCount === selected.length ? 'bg-success' : 'bg-light text-dark border'"
                          title="Players ticked as here">
                        <i class="bi bi-check2-square"></i> {{ presentCount }}/{{ selected.length }} here
                    </span>
                    <span class="d-flex flex-wrap gap-1">
                        <template v-for="b in levelBadges" :key="b.level">
                            <span class="badge rounded-pill" :class="b.cls" :title="'Class ' + b.level + ' (' + b.label + ') - Male'">
                                <i class="bi" :class="b.icon"></i> {{ levelCounts[b.level].M }} Class {{ b.level }} <i class="bi bi-gender-male"></i>
                            </span>
                            <span class="badge rounded-pill" :class="b.cls" :title="'Class ' + b.level + ' (' + b.label + ') - Female'">
                                <i class="bi" :class="b.icon"></i> {{ levelCounts[b.level].F }} Class {{ b.level }} <i class="bi bi-gender-female"></i>
                            </span>
                        </template>
                    </span>
                </h5>
                <div class="d-flex justify-content-end align-items-center gap-2 mb-2">
                    <small class="text-muted">Sort by</small>
                    <div class="btn-group btn-group-sm" role="group" aria-label="Sort selected players">
                        <button type="button" class="btn" :class="sortBy === 'name' ? 'btn-primary' : 'btn-outline-primary'" @click="setSort('name')">
                            <i class="bi bi-sort-alpha-down"></i> Name
                        </button>
                        <button type="button" class="btn" :class="sortBy === 'gender' ? 'btn-primary' : 'btn-outline-primary'" @click="setSort('gender')">
                            <i class="bi bi-gender-ambiguous"></i> Gender
                        </button>
                        <button type="button" class="btn" :class="sortBy === 'level' ? 'btn-primary' : 'btn-outline-primary'" @click="setSort('level')">
                            <i class="bi bi-battery-half"></i> Class
                        </button>
                    </div>
                </div>
                <ul class="list-group">
                    <li class="list-group-item"
                        v-for="p in sortedSelected" 
                        :key="p.id"
						:class="{ 
                            'list-group-item-warning': switchingPlayer && switchingPlayer.id === p.id,
                            'list-group-item-success': lastAddedId === p.id 
                        }"
                        style="transition: background-color 0.5s ease;"
                    >
                        <div v-if="editingId !== p.id" class="d-flex justify-content-between align-items-center">
                            <div class="d-flex align-items-center me-2" style="min-width: 0;">
                                <input v-if="checkInOpen" type="checkbox"
                                       class="form-check-input mt-0 me-2 flex-shrink-0"
                                       style="width: 1.3em; height: 1.3em; cursor: pointer;"
                                       :checked="checkedInIds.has(p.id)"
                                       @change="toggleCheckIn(p.id)"
                                       :title="checkedInIds.has(p.id) ? 'Here - untick if not' : 'Tick when they arrive'"
                                       :aria-label="p.name + ' is here'">
                                <i v-if="p.gender === 'Female'" class="bi bi-gender-female text-danger me-2"></i>
                                <i v-else class="bi bi-gender-male text-primary me-2"></i>
                                <span class="position-relative me-2 flex-shrink-0" style="cursor: pointer;" :title="'Class ' + shownLevel(p) + ' - click to change'" @click.stop="toggleLevelPopup(p.id)">
                                    <i class="bi" :class="[levelInfo(shownLevel(p)).icon, 'text-' + levelInfo(shownLevel(p)).color]"></i>

                                    <div v-if="levelPopupId === p.id" class="level-popup-backdrop" @click.stop="levelPopupId = null"></div>
                                    <div v-if="levelPopupId === p.id" class="level-popup card shadow-sm">
                                        <button v-for="o in levelOptions" :key="o.level" type="button" class="btn btn-sm text-start"
                                                :class="shownLevel(p) === o.level ? 'btn-' + o.color : 'btn-outline-' + o.color"
                                                @click.stop="setLevel(p, o.level)">
                                            <i class="bi" :class="o.icon"></i> Class {{ o.level }}
                                        </button>
                                    </div>
                                </span>
                                <div class="d-flex flex-column" style="min-width: 0;">
                                    <span class="text-truncate" :title="p.name">{{ p.name }}</span>
                                    <small class="text-muted text-truncate" style="font-size: 0.75em; line-height: 1.1;">
                                        <span :title="clubTitle(p)">Club {{ ClubNumber.format(ClubNumber.current(p)) }}<span v-if="!p.clubGames">*</span></span>
                                        <span v-if="p.wtnId" :title="wtnTitle(p)"> · WTN S {{ WtnClient.format(p.wtn && p.wtn.singles) }} · D {{ WtnClient.format(p.wtn && p.wtn.doubles) }}</span>
                                    </small>
                                </div>
                            </div>

                            <div class="btn-group flex-shrink-0" role="group" aria-label="Player Actions">
                              <button type="button" class="btn btn-sm btn-outline-primary" title="Switch" @click="switchPlayer(p)">
                                <i class="bi bi-arrow-clockwise"></i>
                              </button>
                              <button type="button" class="btn btn-sm btn-outline-info" title="Edit" @click="startEditing(p)">
                                <i class="bi bi-pen"></i>
                              </button>
                              <button type="button" class="btn btn-sm btn-outline-danger" title="Remove" @click="removePlayer(p.id)">
                                <i class="bi bi-trash"></i>
                              </button>
                            </div>
                        </div>
                        <div v-else class="row g-2 align-items-center">
                                <div class="col-4">
                                    <input type="text" class="form-control form-control-sm" v-model="editName" placeholder="Name">
                                </div>
                                <div class="col-4">
                                    <select class="form-select form-select-sm" v-model="editGender">
                                        <option value="Male">Male</option>
                                        <option value="Female">Female</option>
                                    </select>
                                </div>
                                <div class="col-4">
                                    <select class="form-select form-select-sm" v-model="editLevel">
                                        <option v-for="o in levelOptions" :key="o.level" :value="o.level">Class {{ o.level }}</option>
                                    </select>
                                </div>
                                <div class="col-12 d-flex flex-wrap align-items-center gap-2 small">
                                    <template v-if="p.wtnId">
                                        <span class="text-muted">WTN:</span>
                                        <span :title="wtnTitle(p)">{{ p.wtnName || p.wtnId }} <span class="text-muted">({{ p.wtnId }})</span></span>
                                        <button type="button" class="btn btn-sm btn-link p-0" @click="openWtnLink(p)">Change</button>
                                        <button type="button" class="btn btn-sm btn-link p-0 text-danger" @click="unlinkWtn(p)">Unlink</button>
                                    </template>
                                    <button v-else type="button" class="btn btn-sm btn-outline-primary" @click="openWtnLink(p)">
                                        <i class="bi bi-link-45deg"></i> Link WTN
                                    </button>
                                </div>
                                <div class="col-12 text-end">
                                    <div class="btn-group">
                                        <button class="btn btn-sm btn-success" title="Save" @click="saveEdit"><i class="bi bi-check"></i></button>
                                        <button class="btn btn-sm btn-secondary" title="Cancel" @click="cancelEdit"><i class="bi bi-x"></i></button>
                                    </div>
                                    <button class="btn btn-sm btn-danger ms-1" title="Permanently Delete" @click="deletePlayer(editingId)">
                                        <i class="bi bi-trash-fill"></i>
                                    </button>
                                </div>
                            </div>
                    </li>
                </ul>
            </div>
            <div v-else class="text-muted fst-italic mt-3">
                No players selected yet.
            </div>

        <div v-if="showLevelGuide" class="modal custom-modal-backdrop" tabindex="-1">
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content">
                    <div class="modal-header bg-primary text-white">
                        <h5 class="modal-title"><i class="bi bi-info-circle-fill me-2"></i>Pro Tip: Player Levels</h5>
                        <button type="button" class="btn-close btn-close-white" @click="showLevelGuide = false"></button>
                    </div>
                    <div class="modal-body">
                        <p class="mb-3">You can quickly change any player's level by tapping the <strong>battery icon</strong> next to their name.</p>
                        <p class="mb-3"><template v-if="tournamentMode && teamSize === 8">Aim for an equal number of Class A, Class B, Class C, and Class D players. (e.g., 8 Class A, 8 Class B, 8 Class C, 8 Class D).</template><template v-else-if="tournamentMode">Aim for an equal number of Class A, Class B, and Class C players. (e.g., 8 Class A, 8 Class B, 8 Class C).</template><template v-else>Aim for roughly 25% Class A, 50% Class B, and 25% Class C players. (e.g., 5 Class A, 10 Class B, 5 Class C).</template></p>
                        <div class="text-center mb-3">
                            <div class="d-inline-flex flex-column gap-2 p-3 border rounded bg-light" style="min-width: 160px;">
                                <div v-for="o in levelOptions" :key="o.level" class="d-flex align-items-center gap-2">
                                    <i class="bi fs-5" :class="[o.icon, 'text-' + o.color]"></i>
                                    <span><strong>Class {{ o.level }}</strong> — {{ o.label }}</span>
                                </div>
                            </div>
                        </div>
                        <p class="text-muted mb-0"><i class="bi bi-stars text-warning me-1"></i>Setting accurate levels helps generate <strong>more balanced and competitive matches</strong> when you create the schedule.</p>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-primary" @click="showLevelGuide = false">Got it!</button>
                    </div>
                </div>
            </div>
        </div>

        <div v-if="wtnLinking" class="modal custom-modal-backdrop" tabindex="-1">
            <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                <div class="modal-content">
                    <div class="modal-header bg-primary text-white">
                        <h5 class="modal-title"><i class="bi bi-link-45deg me-2"></i>Link {{ wtnLinking.name }} to WTN</h5>
                        <button type="button" class="btn-close btn-close-white" @click="closeWtnLink"></button>
                    </div>
                    <div class="modal-body">
                        <form class="d-flex gap-2 mb-2" @submit.prevent="runWtnSearch">
                            <input type="text" class="form-control form-control-sm" v-model="wtnTerm" placeholder="Name on World Tennis Number">
                            <select class="form-select form-select-sm" style="max-width: 7rem;" v-model="wtnNationality">
                                <option value="IRL">Ireland</option>
                                <option value="GBR">UK</option>
                                <option value="">Any</option>
                            </select>
                            <button type="submit" class="btn btn-sm btn-primary" :disabled="wtnSearching">
                                <span v-if="wtnSearching" class="spinner-border spinner-border-sm"></span>
                                <i v-else class="bi bi-search"></i>
                            </button>
                        </form>
                        <div class="form-check small mb-2">
                            <input class="form-check-input" type="checkbox" id="wtnRatedOnly" v-model="wtnRatedOnly" @change="runWtnSearch">
                            <label class="form-check-label" for="wtnRatedOnly">Only people with a WTN</label>
                        </div>
                        <p v-if="wtnSearched && !wtnResults.length" class="text-muted small mb-0">
                            Nobody found. Try the surname only, another country, or untick "Only people with a WTN".
                        </p>
                        <ul v-if="wtnResults.length" class="list-group">
                            <li v-for="person in wtnResults" :key="person.tennisId"
                                class="list-group-item list-group-item-action d-flex justify-content-between align-items-center"
                                :class="{ 'list-group-item-primary': person.tennisId === wtnLinking.wtnId }"
                                style="cursor: pointer;" @click="chooseWtnPerson(person)">
                                <span>
                                    <strong>{{ person.name }}</strong>
                                    <br><small class="text-muted">{{ person.nationality }}<template v-if="person.birthYear"> · born {{ person.birthYear }}</template><template v-if="person.sex"> · {{ person.sex }}</template> · {{ person.tennisId }}</small>
                                </span>
                                <span class="text-end small flex-shrink-0 ms-2">
                                    S {{ WtnClient.format(person.wtn.singles) }}<br>D {{ WtnClient.format(person.wtn.doubles) }}
                                </span>
                            </li>
                        </ul>
                        <p v-if="wtnTotal > wtnResults.length" class="text-muted small mt-2 mb-0">
                            Showing {{ wtnResults.length }} of {{ wtnTotal }}. Type the full name to narrow it down.
                        </p>
                    </div>
                    <div class="modal-footer">
                        <small class="text-muted me-auto">Lower WTN is better (1 pro – 40 beginner)</small>
                        <button type="button" class="btn btn-secondary" @click="closeWtnLink">Cancel</button>
                    </div>
                </div>
            </div>
        </div>

        <div v-if="showSpondLogin" class="modal custom-modal-backdrop" tabindex="-1">
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content">
                    <div class="modal-header bg-success text-white">
                        <h5 class="modal-title"><i class="bi bi-cloud-download me-2"></i>Sign in to Spond</h5>
                        <button type="button" class="btn-close btn-close-white" @click="closeSpondLogin"></button>
                    </div>
                    <div class="modal-body">
                        <template v-if="!spond2faToken">
                            <p class="text-muted small mb-3">
                                Your Spond login is sent straight to Spond and never stored — only the
                                session token is kept on this device, so you should only need this once.
                            </p>
                            <div class="mb-2">
                                <label class="form-label">Spond email</label>
                                <input type="email" class="form-control" v-model="spondEmail" autocomplete="username" placeholder="you@example.com">
                            </div>
                            <div class="mb-2">
                                <label class="form-label">Spond password</label>
                                <input type="password" class="form-control" v-model="spondPassword" autocomplete="current-password" @keyup.enter="doSpondLogin">
                            </div>
                        </template>
                        <template v-else>
                            <p class="mb-3">Spond sent a verification code to your phone. Enter it below.</p>
                            <input type="text" class="form-control" v-model="spond2faCode" inputmode="numeric" placeholder="6-digit code" @keyup.enter="doSpond2fa">
                        </template>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" @click="closeSpondLogin">Cancel</button>
                        <button v-if="!spond2faToken" type="button" class="btn btn-success" @click="doSpondLogin" :disabled="spondBusy">
                            <span v-if="spondBusy" class="spinner-border spinner-border-sm me-1"></span>Sign in
                        </button>
                        <button v-else type="button" class="btn btn-success" @click="doSpond2fa" :disabled="spondBusy">Verify</button>
                    </div>
                </div>
            </div>
        </div>

        <div v-if="showNewPlayerPrompt" class="modal custom-modal-backdrop" tabindex="-1">
            <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                <div class="modal-content">
                    <div class="modal-header bg-info text-white">
                        <h5 class="modal-title"><i class="bi bi-person-plus-fill me-2"></i>New player{{ newPlayerRows.length > 1 ? 's' : '' }} from Spond</h5>
                    </div>
                    <div class="modal-body">
                        <p class="small text-muted">
                            Set the gender and class so the matches come out balanced.
                        </p>
                        <div v-for="row in newPlayerRows" :key="row.id" class="border rounded p-2 mb-2">
                            <div class="fw-bold mb-2">
                                <i v-if="row.gender === 'Female'" class="bi bi-gender-female text-danger"></i>
                                <i v-else-if="row.gender === 'Male'" class="bi bi-gender-male text-primary"></i>
                                <i v-else class="bi bi-question-circle text-warning"></i>
                                {{ row.name }}
                            </div>
                            <div class="d-flex flex-wrap gap-2">
                                <div class="btn-group btn-group-sm" role="group">
                                    <button type="button" class="btn"
                                            :class="row.gender === 'Male' ? 'btn-primary' : 'btn-outline-primary'"
                                            @click="row.gender = 'Male'">
                                        <i class="bi bi-gender-male"></i> Male
                                    </button>
                                    <button type="button" class="btn"
                                            :class="row.gender === 'Female' ? 'btn-danger' : 'btn-outline-danger'"
                                            @click="row.gender = 'Female'">
                                        <i class="bi bi-gender-female"></i> Female
                                    </button>
                                </div>
                                <div class="btn-group btn-group-sm" role="group">
                                    <button v-for="o in levelOptions" :key="o.level" type="button" class="btn"
                                            :class="row.level === o.level ? 'btn-' + o.color : 'btn-outline-' + o.color"
                                            @click="row.level = o.level">
                                        <i class="bi" :class="o.icon"></i> {{ o.level }}
                                    </button>
                                </div>
                            </div>
                        </div>
                        <p v-if="!newPlayersReady" class="small text-warning mb-0">
                            <i class="bi bi-exclamation-triangle"></i> Pick a gender for everyone to continue.
                        </p>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-link btn-sm text-muted me-auto" @click="dismissNewPlayerPrompt">
                            I'll do it later
                        </button>
                        <button type="button" class="btn btn-info" :disabled="!newPlayersReady" @click="saveNewPlayerDetails">
                            <i class="bi bi-check-lg"></i> Save
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <div v-if="showSpondPicker" class="modal custom-modal-backdrop" tabindex="-1">
            <div class="modal-dialog modal-dialog-centered modal-dialog-scrollable">
                <div class="modal-content">
                    <div class="modal-header bg-success text-white">
                        <h5 class="modal-title"><i class="bi bi-calendar-event me-2"></i>Which event?</h5>
                        <button type="button" class="btn-close btn-close-white" @click="showSpondPicker = false"></button>
                    </div>
                    <div class="modal-body p-0">
                        <ul class="list-group list-group-flush">
                            <li v-for="ev in spondEvents" :key="ev.id"
                                class="list-group-item list-group-item-action d-flex justify-content-between align-items-center"
                                style="cursor: pointer;" @click="chooseSpondEvent(ev)">
                                <span>{{ SpondClient.eventLabel(ev) }}</span>
                                <i class="bi bi-chevron-right text-muted"></i>
                            </li>
                        </ul>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-link btn-sm text-muted me-auto" @click="loadPastSpondEvents">
                            Show past events
                        </button>
                        <button type="button" class="btn btn-link btn-sm text-muted" @click="showSpondPicker = false; signOutOfSpond()">
                            Sign out
                        </button>
                        <button type="button" class="btn btn-secondary" @click="showSpondPicker = false">Cancel</button>
                    </div>
                </div>
            </div>
        </div>
    </div>
    `
};
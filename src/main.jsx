import React, { useEffect, useState, useRef, useMemo, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { supabase } from "./supabase";
import { getNextBid, formatBid, getOpeningBid } from "./bidding";
import "./style.css";

const TEAMS = ["CSK", "MI", "RCB", "KKR", "DC", "SRH", "RR", "PBKS", "GT", "LSG"];
const MAX_SQUAD_SIZE = 25;
const MAX_OVERSEAS_SLOTS = 8;
const DEFAULT_BID_TIMER_SECONDS = 10;
const MIN_BID_TIMER_SECONDS = 5;
const MAX_BID_TIMER_SECONDS = 60;
const PLAYER_DIRECTORY_PAGE_SIZE = 30;
function canSettleBid({ team, player, amountLakh, teamSetup, purchases }) {
  if (!TEAMS.includes(team) || !player || !Number.isFinite(Number(amountLakh))) return false;
  const setup = teamSetup?.[team];
  if (!setup || ![setup.purse, setup.squadSlots, setup.osSlots].every((value) => value !== "" && Number.isFinite(Number(value)))) return false;
  const purse = Number(setup.purse);
  const squadSlots = Number(setup.squadSlots);
  const overseasSlots = Number(setup.osSlots);
  if (purse < Number(amountLakh) / 100 || squadSlots < 0 || squadSlots > MAX_SQUAD_SIZE || overseasSlots < 0 || overseasSlots > MAX_OVERSEAS_SLOTS) return false;
  const teamPurchases = purchases.filter((purchase) => purchase.team === team);
  const squadUsed = MAX_SQUAD_SIZE - squadSlots + teamPurchases.length;
  const isOverseas = !String(player.country || "").toLowerCase().includes("india");
  const overseasUsed = MAX_OVERSEAS_SLOTS - overseasSlots
    + teamPurchases.filter((purchase) => !String(purchase.country || "").toLowerCase().includes("india")).length;
  return squadUsed < MAX_SQUAD_SIZE && (!isOverseas || overseasUsed < MAX_OVERSEAS_SLOTS);
}
function getErrorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && typeof error.message === "string") return error.message;
  return String(error);
}
function isLocalDevelopmentHost() {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(window.location.hostname);
}
const TEAM_COLORS = {
  CSK: "#f5c400", MI: "#2784ff", RCB: "#ef4444", KKR: "#a855f7",
  DC: "#3b82f6", SRH: "#f97316", RR: "#ec4899", PBKS: "#e11d48",
  GT: "#14b8a6", LSG: "#800020"
};
const INITIAL_TEAM_SQUADS = {
  CSK: [
    ["Sanju Samson", 1800], ["Ayush Mhatre", 30], ["Jos Buttler", 1000, true], ["Tim David", 200, true],
    ["Jamie Overton", 150, true], ["Prince Yadav", 30], ["Rinku Singh", 1000], ["Washington Sundar", 200],
    ["Karthik Tyagi", 30], ["Urvil Patel", 30], ["Harshit Rana", 400], ["Mukesh Choudhary", 30],
    ["Digvesh Rathi", 30], ["Noor Ahmed", 1000, true], ["Liam Livingstone", 600, true], ["Anukul Roy", 40],
    ["Rahul Chahar", 520], ["Shreyas Gopal", 30], ["Ramakrishna Gosh", 30], ["Shardul Thakur", 200]
  ],
  GT: [
    ["Shubhman Gill", 1650], ["Tom Banton", 200, true], ["Anuj Rawat", 30], ["Glenn Phillips", 200, true],
    ["Nishant Sindhu", 30], ["Sai Sudharshan", 850], ["Rahul Tewatia", 400], ["Jason Holder", 700, true],
    ["Rashid Khan", 1800, true], ["Kagiso Rabada", 1075, true], ["Mohammad Siraj", 1225], ["Gurnoor Brar", 130],
    ["Manav Suthar", 30], ["Kumar Kushagra", 65], ["Ashok Sharma", 90], ["Arshad Khan", 130],
    ["Risabh Pant", 750], ["Suryansh Shedge", 30], ["Shivam Dube", 800], ["Ramandeep Singh", 200],
    ["Kyle Jamieson", 200, true], ["Harshal Patel", 400], ["Jayanth Yadav", 75]
  ],
  RCB: [
    ["Virat Kohli", 2100], ["Rajat Patidar", 1100], ["Phil Salt", 1150, true], ["KL Rahul", 1200],
    ["Bhuvneshwar Kumar", 1075], ["Josh Hazlewood", 1250, true], ["Krunal Pandya", 575], ["Mukul Choudhary", 260],
    ["Dewald Brevis", 200, true], ["Romario Shepherd", 150, true], ["Nuwan Thushara", 160, true], ["Jordan Cox", 75, true],
    ["Rasikh Dar Salman", 600], ["Suyash Sharma", 260], ["Vicky Ostwal", 30], ["Abhinandan Singh", 30],
    ["Kanishk Chouhan", 30], ["Yash Dayal", 500], ["Arshin Kuralani", 30]
  ],
  DC: [
    ["Axar Patel", 1650], ["Prithvi Shaw", 75], ["Devdutt Padikkal", 200], ["Jitesh Sharma", 800],
    ["Will Jacks", 525, true], ["Tristan Stubbs", 1000, true], ["Abdul Samad", 210], ["Ashutosh Sharma", 380],
    ["Auqib Nabi", 840], ["Mukesh Kumar", 800], ["Vipraj Nigam", 50], ["Tripurana Vijay", 30],
    ["Zeeshan Ansari", 40], ["Akshit Raghuvanshi", 110], ["Lungi Ngidi", 200, true], ["Quinton de Kock", 100, true],
    ["Jacob Duffy", 200, true]
  ],
  SRH: [
    ["Heinrich Klassen", 2300, true], ["Ishan Kishan", 1400], ["Sunil Narine", 1200, true], ["Abhishek Sharma", 1400],
    ["NKR", 600], ["Khaleel Ahmed", 480], ["Nathan Ellis", 200, true], ["Eshan Malinga", 120, true],
    ["Salil Arora", 150], ["Raj Angad Bawa", 30], ["Harsh Dubey", 30], ["Praful Hinge", 30],
    ["Sakib Hussain", 30], ["Shivang Kumar", 30], ["Krains Fuletra", 30], ["Rovman Powell", 75, true]
  ],
  MI: [
    ["Rohit Sharma", 1630], ["Surya Kumar Yadav", 1635], ["Tilak Varma", 800], ["Ryan Rickleton", 100, true],
    ["Naman dhir", 525], ["Sherfane Rutherford", 260, true], ["Mitchell Santner", 200, true], ["Corbin Bosch", 75, true],
    ["Arshdeep Singh", 1800], ["Jasprit Bumrah", 1800], ["Raghu Sharma", 30], ["Sameer Rizvi", 100],
    ["Smaran Ravichandran", 30], ["Akeal Hosein", 200, true]
  ],
  RR: [
    ["Yashasvi Jaiswal", 1800], ["Riyan Parag", 1400], ["Dhruv Jurel", 1400], ["Ravindra Jadeja", 1400],
    ["Jofra Archer", 1250, true], ["Mohammed Shami", 800], ["Ravi Bishnoi", 720], ["Sandeep Sharma", 400],
    ["Nandre Burger", 350, true], ["Dasun Shanaka", 200, true], ["Vaibhav Sooryavanshi", 110], ["Donovan Ferreira", 100, true],
    ["Sushant Mishra", 90], ["Shubham Dubey", 80], ["Manimaran Siddharth", 75], ["Aman Rao Perala", 30],
    ["Brijesh Sharma", 30], ["Lhuan-dre Pretorius", 30, true], ["Yash Raj Punja", 30]
  ],
  PBKS: [
    ["Shreyas Iyer", 2675], ["Hardik Pandya", 1800], ["Yuzvendra Chahal", 1800], ["Cameron Green", 1260, true],
    ["Shashank Singh", 550], ["Prasidh Krishna", 500], ["Ben Dwarshuis", 440, true], ["Prabhsimran Singh", 400],
    ["Priyansh Arya", 380], ["Cooper Connolly", 300, true], ["T. Natarajan", 250], ["Azmatullah Omarzai", 240, true],
    ["Vyshak Vijaykumar", 180], ["Yash Thakur", 160], ["Harpreet Brar", 150], ["Vishnu Vinod", 95],
    ["Xavier Bartlett", 80, true], ["Harnoor Pannu", 30], ["Musheer Khan", 30]
  ],
  KKR: [
    ["Varun Chakravarthy", 1200], ["Angkrish Raghuvanshi", 300], ["Finn Allen", 200, true], ["Vaibhav Arora", 180],
    ["Tim Seifert", 150, true], ["Manish Pandey", 75], ["Prashant Solanki", 30], ["Sarthak Ranjan", 30],
    ["Saurabh Dubey", 30], ["Kartik Sharma", 720], ["Gurjapneet Singh", 110], ["Pat Cummins", 1500, true],
    ["Aniket Verma", 30], ["David Miller", 200, true], ["Marcus Stoinis", 700, true], ["Sai Kishore", 200],
    ["Ruturaj Gaikwad", 1200], ["Jack Edwards", 150, true], ["Brydon Carse", 75, true], ["Ashwani Kumar", 200]
  ]
};
function getInitialTeamSquad(team) {
  return (INITIAL_TEAM_SQUADS[team] || []).map(([playerName, valueLakh, overseas]) => ({
    playerName, valueLakh, country: overseas ? "Overseas" : "India", isAuctionBuy: false
  }));
}

const playerPhotoCache = new Map();

function PlayerPortrait({ player, compact = false }) {
  const playerName = player?.player_name || player?.playerName || "Unknown Player";
  const rawImage = player?.image_url || player?.photo_url || player?.player_image_url || player?.player_photo_url || player?.profile_image || player?.player_image || player?.imageUrl || player?.photoUrl || player?.image || player?.photo || "";
  const suppliedImageUrl = typeof rawImage === "string" ? rawImage : rawImage?.url || rawImage?.src || "";
  const [imageUrl, setImageUrl] = useState("");
  const [imageFailed, setImageFailed] = useState(false);
  const [failedSuppliedImageUrl, setFailedSuppliedImageUrl] = useState("");
  const [shouldLoadImage, setShouldLoadImage] = useState(!compact);
  const portraitRef = useRef(null);
  const initials = playerName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "PL";

  useEffect(() => {
    if (!compact || shouldLoadImage) return;
    const element = portraitRef.current;
    if (!element || typeof window.IntersectionObserver !== "function") {
      setShouldLoadImage(true);
      return;
    }
    const observer = new window.IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setShouldLoadImage(true);
        observer.disconnect();
      }
    }, { rootMargin: "160px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [compact, playerName, shouldLoadImage]);

  useEffect(() => {
    if (compact && !shouldLoadImage) return;
    let active = true;
    setImageUrl("");
    setImageFailed(false);
    if (suppliedImageUrl && suppliedImageUrl !== failedSuppliedImageUrl) {
      setImageUrl(suppliedImageUrl);
      return () => { active = false; };
    }
    const cacheKey = `${playerName.toLocaleLowerCase()}:${compact ? "160" : "500"}`;
    if (playerPhotoCache.has(cacheKey)) {
      setImageUrl(playerPhotoCache.get(cacheKey) || "");
      setImageFailed(false);
      return () => { active = false; };
    }

    const params = new URLSearchParams({
      action: "query", format: "json", formatversion: "2", prop: "pageimages",
      piprop: "thumbnail", pithumbsize: compact ? "160" : "500", redirects: "1", origin: "*", titles: playerName
    });
    fetch(`https://en.wikipedia.org/w/api.php?${params}`)
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        const page = data?.query?.pages?.[0];
        const source = page && !page.missing ? page.thumbnail?.source || "" : "";
        playerPhotoCache.set(cacheKey, source || null);
        if (active) { setImageUrl(source); setImageFailed(false); }
      })
      .catch(() => {
        playerPhotoCache.set(cacheKey, null);
        if (active) { setImageUrl(""); setImageFailed(false); }
      });
    return () => { active = false; };
  }, [playerName, suppliedImageUrl, failedSuppliedImageUrl, compact, shouldLoadImage]);

  return <div ref={portraitRef} className={`playerPhoto${compact ? " playerPhotoCompact" : ""}${imageUrl && !imageFailed ? " hasPlayerImage" : ""}`} aria-label={`${playerName} portrait`}>
    {imageUrl && !imageFailed ? <img src={imageUrl} alt={playerName} loading={compact ? "lazy" : "eager"} onError={() => imageUrl === suppliedImageUrl ? setFailedSuppliedImageUrl(suppliedImageUrl) : setImageFailed(true)} /> : initials}
  </div>;
}

const INITIAL_TEAM_SETUP = {
  CSK: { purse: "56.30", squadSlots: "5", osSlots: "3" },
  MI: { purse: "38.15", squadSlots: "11", osSlots: "3" },
  RCB: { purse: "20.25", squadSlots: "6", osSlots: "2" },
  KKR: { purse: "57.60", squadSlots: "5", osSlots: "1" },
  DC: { purse: "54.45", squadSlots: "8", osSlots: "3" },
  SRH: { purse: "51.45", squadSlots: "9", osSlots: "3" },
  RR: { purse: "27.05", squadSlots: "6", osSlots: "3" },
  PBKS: { purse: "16.80", squadSlots: "6", osSlots: "3" },
  GT: { purse: "19.40", squadSlots: "2", osSlots: "2" },
  LSG: { purse: "47.50", squadSlots: "9", osSlots: "3" }
};

const NEW_ROOM_TEAM_SETUP = {
  ...INITIAL_TEAM_SETUP,
  LSG: { purse: "46.45", squadSlots: "9", osSlots: "3" }
};

function normalizeTeamSetup(value) {
  return Object.fromEntries(TEAMS.map((team) => [team, {
    ...INITIAL_TEAM_SETUP[team],
    ...(value?.[team] && typeof value[team] === "object" ? value[team] : {})
  }]));
}

const DEFAULT_LSG_STARTING_SQUAD = [
  { team: "LSG", playerName: "Mitch Marsh", amountLakh: 340, country: "Australia" },
  { team: "LSG", playerName: "Venkatesh Iyer", amountLakh: 700, country: "India" },
  { team: "LSG", playerName: "Josh Inglis", amountLakh: 860, country: "Australia" },
  { team: "LSG", playerName: "Nicholas Pooran", amountLakh: 2100, country: "West Indies" },
  { team: "LSG", playerName: "Ayush Badoni", amountLakh: 400, country: "India" },
  { team: "LSG", playerName: "Sarfraz Khan", amountLakh: 200, country: "India" },
  { team: "LSG", playerName: "Sam Curran", amountLakh: 200, country: "England" },
  { team: "LSG", playerName: "Shahbaz Ahmed", amountLakh: 240, country: "India" },
  { team: "LSG", playerName: "Kuldeep Yadav", amountLakh: 1325, country: "India" },
  { team: "LSG", playerName: "Anshul Kamboj", amountLakh: 200, country: "India" },
  { team: "LSG", playerName: "Moshin Khan", amountLakh: 400, country: "India" },
  { team: "LSG", playerName: "Madhav Tiwari", amountLakh: 30, country: "India" },
  { team: "LSG", playerName: "Aiden Markram", amountLakh: 200, country: "South Africa" },
  { team: "LSG", playerName: "Mayank Yadav", amountLakh: 1100, country: "India" },
  { team: "LSG", playerName: "Arjun Tendulkar", amountLakh: 30, country: "India" },
  { team: "LSG", playerName: "Akash Singh", amountLakh: 30, country: "India" }
];

function App() {
  const [players, setPlayers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [activeRoom, setActiveRoom] = useState(null);
  const isRoomArchived = Boolean(activeRoom?.archived_at);
  const [hasStartingLsgSquad, setHasStartingLsgSquad] = useState(false);
  const [startingSquad, setStartingSquad] = useState([]);
  const [myRooms, setMyRooms] = useState([]);
  const [roomNameDraft, setRoomNameDraft] = useState("IPL Mock Auction");
  const [roomCodeDraft, setRoomCodeDraft] = useState("");
  const [roomBusy, setRoomBusy] = useState(false);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [guestName, setGuestName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [franchiseOwners, setFranchiseOwners] = useState([]);
  const [currentPlayerIndex, setCurrentPlayerIndex] = useState(0);
  const [currentBid, setCurrentBid] = useState(0);
  const [bidTeam, setBidTeam] = useState("");
  const [bidSubmitting, setBidSubmitting] = useState(false);
  const [bidMessage, setBidMessage] = useState("");
  const [activeTab, setActiveTab] = useState("live");
  const [teamSetup, setTeamSetup] = useState(INITIAL_TEAM_SETUP);
  const [purchases, setPurchases] = useState([]);
  const [bidHistory, setBidHistory] = useState([]);
  const [hostAnnouncement, setHostAnnouncement] = useState("");
  const [announcementDraft, setAnnouncementDraft] = useState("");
  const [teamSearch, setTeamSearch] = useState("");
  const [teamSort, setTeamSort] = useState("default");
  const [myTeamOnly, setMyTeamOnly] = useState(false);
  const [playerSearch, setPlayerSearch] = useState("");
  const [playerStatusFilter, setPlayerStatusFilter] = useState("all");
  const [playerSetFilter, setPlayerSetFilter] = useState("");
  const [playerDirectoryPage, setPlayerDirectoryPage] = useState(1);
  const [unsoldPlayers, setUnsoldPlayers] = useState([]);
  const [unsoldSelectionIds, setUnsoldSelectionIds] = useState([]);
  const [unsoldSelections, setUnsoldSelections] = useState([]);
  const [unsoldSelectionBusy, setUnsoldSelectionBusy] = useState(false);
  const [unsoldSelectionMessage, setUnsoldSelectionMessage] = useState("");
  const [unsoldAuctionStarted, setUnsoldAuctionStarted] = useState(false);
  const [finalUnsoldAuctionPlayers, setFinalUnsoldAuctionPlayers] = useState([]);

  const [lotResult, setLotResult] = useState(null);
  const [showSetQueue, setShowSetQueue] = useState(false);
  const resolvedPlayerIndex = useRef(-1);
  const [bidTimer, setBidTimer] = useState({ durationSeconds: DEFAULT_BID_TIMER_SECONDS, remainingSeconds: DEFAULT_BID_TIMER_SECONDS, deadlineMs: null, running: false, paused: false });
  const [timerDraft, setTimerDraft] = useState(DEFAULT_BID_TIMER_SECONDS);
  const [auctionStarted, setAuctionStarted] = useState(false);
  const [playerOrderIds, setPlayerOrderIds] = useState([]);
  const [timerNow, setTimerNow] = useState(Date.now());
  const [roomReady, setRoomReady] = useState(false);
  const [syncMessage, setSyncMessage] = useState("Connecting to shared auction room…");
  const [audioEnabled, setAudioEnabled] = useState(() => localStorage.getItem("ipl-auction-team-audio") !== "false");
  const teamAudioEnabledRef = useRef(localStorage.getItem("ipl-auction-team-audio") !== "false");
  const [micAnnouncerEnabled, setMicAnnouncerEnabled] = useState(() => localStorage.getItem("ipl-auction-voice") !== "false");
  const [compactMode, setCompactMode] = useState(() => localStorage.getItem("ipl-auction-compact") === "true");
  const [reduceMotion, setReduceMotion] = useState(() => localStorage.getItem("ipl-auction-motion") === "true");
  const [showDisplaySettings, setShowDisplaySettings] = useState(false);
  const [showSoundCheck, setShowSoundCheck] = useState(false);
  const lastSyncedJson = useRef("");
  const authUserIdRef = useRef("");
  const ownerBidRequestCount = useRef(0);
  const ownerBidRequestHandled = useRef(0);
  const pendingBidSnapshot = useRef(null);
  const hostRefreshResetDone = useRef(false);
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const currentAuctionRef = useRef({ currentPlayerIndex, currentBid, bidTeam });
  currentAuctionRef.current = { currentPlayerIndex, currentBid, bidTeam };
  const audioContextRef = useRef(null);
  const announcedPlayerRef = useRef(null);
  const announcedResultRef = useRef(null);
  const announcedBidRef = useRef("");
  const lastTickSecondRef = useRef(null);
  const lastResolvedSoundRef = useRef(null);

  function resetAuctionAnnouncements() {
    announcedPlayerRef.current = null;
    announcedResultRef.current = null;
    announcedBidRef.current = "";
    lastResolvedSoundRef.current = null;
    lastTickSecondRef.current = null;
  }

  function playAuctionTone(frequency, duration = 0.09, type = "square", volume = 0.045) {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioContextRef.current) audioContextRef.current = new AudioContextClass();
      const context = audioContextRef.current;
      const startTone = () => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(frequency, context.currentTime);
        gain.gain.setValueAtTime(volume, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + duration);
      };
      if (context.state === "suspended") context.resume().then(startTone).catch(() => {});
      else startTone();
    } catch (soundError) { /* Audio is optional; bidding must remain usable. */ }
  }

  async function enableAudioFromUserGesture() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) { setAuthMessage("This browser does not support auction audio."); return; }
      if (!audioContextRef.current) audioContextRef.current = new AudioContextClass();
      await audioContextRef.current.resume();
      setAudioEnabled(audioContextRef.current.state === "running");
      playAuctionTone(880, 0.22, "sine", 0.09);
    } catch (soundError) {
      setAuthMessage("Could not enable sound. Check your browser/device audio settings.");
    }
  }

  function unlockAuctionAudio() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioContextRef.current) audioContextRef.current = new AudioContextClass();
      if (audioContextRef.current.state === "suspended") audioContextRef.current.resume();
    } catch (soundError) { /* Audio is optional. */ }
  }

  function playBidSound() {
    unlockAuctionAudio();
    playAuctionTone(880, 0.10, "sine", 0.075);
    window.setTimeout(() => playAuctionTone(1175, 0.14, "sine", 0.065), 90);
  }

  function playBombTick() {
    unlockAuctionAudio();
    playAuctionTone(185, 0.16, "square", 0.075);
    window.setTimeout(() => playAuctionTone(105, 0.11, "triangle", 0.055), 70);
  }

  function playSoldCelebration() {
    unlockAuctionAudio();
    playAuctionTone(523, 0.18, "triangle", 0.075);
    window.setTimeout(() => playAuctionTone(659, 0.18, "triangle", 0.075), 130);
    window.setTimeout(() => playAuctionTone(784, 0.28, "triangle", 0.08), 260);
    window.setTimeout(() => playAuctionTone(1047, 0.36, "sine", 0.07), 390);
  }

  // Original, locally synthesized franchise stings; no external audio files.
  function playTeamAnthem(team) {
    if (!teamAudioEnabledRef.current) { playSoldCelebration(); return; }
    const melodies = {
      CSK: [659, 784, 988, 784], MI: [523, 659, 784, 1047], RCB: [392, 523, 659, 784],
      KKR: [587, 740, 880, 1175], DC: [494, 622, 740, 988], SRH: [440, 554, 659, 880],
      RR: [698, 880, 1047, 1319], PBKS: [587, 698, 880, 1047], GT: [523, 659, 831, 1047], LSG: [440, 587, 740, 988]
    };
    unlockAuctionAudio();
    (melodies[team] || [523, 659, 784, 1047]).forEach((note, index) => window.setTimeout(() => playAuctionTone(note, index === 3 ? 0.3 : 0.16, "triangle", 0.065), index * 115));
  }

  async function toggleTeamAudio() {
    if (teamAudioEnabledRef.current) {
      teamAudioEnabledRef.current = false;
      localStorage.setItem("ipl-auction-team-audio", "false");
      setAudioEnabled(false);
      return;
    }
    await enableAudioFromUserGesture();
    teamAudioEnabledRef.current = true;
    localStorage.setItem("ipl-auction-team-audio", "true");
    setAudioEnabled(true);
  }

  function playUnsoldHorn() {
    unlockAuctionAudio();
    playAuctionTone(220, 0.42, "sawtooth", 0.09);
    window.setTimeout(() => playAuctionTone(165, 0.48, "sawtooth", 0.085), 360);
    window.setTimeout(() => playAuctionTone(130, 0.58, "square", 0.075), 760);
  }

  function updateRoomUrl(joinCode) {
    const url = new URL(window.location.href);
    if (joinCode) url.searchParams.set("room", joinCode);
    else url.searchParams.delete("room");
    window.history.replaceState({}, "", url);
  }

  function activateRoom(room) {
    resetAuctionAnnouncements();
    lastSyncedJson.current = "";
    ownerBidRequestCount.current = 0;
    ownerBidRequestHandled.current = 0;
    pendingBidSnapshot.current = null;
    resolvedPlayerIndex.current = -1;
    setAuctionStarted(false);
    setTeamSetup(INITIAL_TEAM_SETUP);
    setHasStartingLsgSquad(false);
    setStartingSquad([]);
    setCurrentPlayerIndex(0);
    setCurrentBid(getOpeningBid(players[0]?.reserve_price_lakh || 0));
    setBidTeam("");
    setPurchases([]);
    setBidHistory([]);
    setHostAnnouncement("");
    setAnnouncementDraft("");
    setUnsoldPlayers([]);
    setUnsoldSelectionIds([]);
    setUnsoldSelections([]);
    setUnsoldAuctionStarted(false);
    setFinalUnsoldAuctionPlayers([]);
    setLotResult(null);
    setPlayerOrderIds([]);
    setBidTimer({ durationSeconds: DEFAULT_BID_TIMER_SECONDS, remainingSeconds: DEFAULT_BID_TIMER_SECONDS, deadlineMs: null, running: false, paused: false });
    setActiveTab("live");
    setFranchiseOwners([]);
    setActiveRoom(room);
    setProfile({ role: room.role, franchise: room.franchise || null });
    setTimerDraft(DEFAULT_BID_TIMER_SECONDS);
    setRoomCodeDraft("");
    setAuthMessage("");
    setSyncMessage("Connecting to auction room…");
    setRoomReady(false);
    updateRoomUrl(room.join_code);
  }

  async function enterAuctionRoom(code) {
    const normalizedCode = String(code || "").trim().toUpperCase();
    if (!normalizedCode) { setAuthMessage("Enter the auction join code."); return; }
    setRoomBusy(true);
    setAuthMessage("");
    try {
      const { data, error } = await supabase.rpc("join_auction_room", { p_join_code: normalizedCode });
      if (error) throw error;
      if (!data?.room_id || !data?.role) throw new Error("The room response was incomplete. Check the join code and try again.");
      activateRoom(data);
      setMyRooms((previous) => [
        { room_id: data.room_id, join_code: data.join_code, room_name: data.room_name, role: data.role, franchise: data.franchise, status: data.status },
        ...previous.filter((room) => room.room_id !== data.room_id)
      ]);
    } catch (joinError) {
      setAuthMessage("Could not join auction: " + getErrorMessage(joinError));
    } finally {
      setRoomBusy(false);
    }
  }

  async function createAuctionRoom() {
    const roomName = roomNameDraft.trim();
    if (!roomName) { setAuthMessage("Enter a name for the auction."); return; }
    if (!players.length) { setAuthMessage("Player data is still loading. Try again in a moment."); return; }
    setRoomBusy(true);
    setAuthMessage("");
    const initialState = {
      teamSetup: NEW_ROOM_TEAM_SETUP,
      currentPlayerIndex: 0,
      currentBid: getOpeningBid(players[0].reserve_price_lakh),
      bidTeam: "",
      purchases: [],
      hasStartingLsgSquad: true,
      startingSquad: DEFAULT_LSG_STARTING_SQUAD,
      bidHistory: [],
      hostAnnouncement: "",
      unsoldPlayers: [],
      bidTimer: { durationSeconds: DEFAULT_BID_TIMER_SECONDS, remainingSeconds: DEFAULT_BID_TIMER_SECONDS, deadlineMs: null, running: false, paused: false },
      auctionStarted: false,
      playerOrderIds: [],
      lotResult: null,
      unsoldAuctionStarted: false,
      finalUnsoldAuctionPlayers: []
    };
    try {
      const { data, error } = await supabase.rpc("create_auction_room", {
        p_room_name: roomName,
        p_initial_state: initialState
      });
      if (error) throw error;
      if (!data?.room_id || !data?.join_code) throw new Error("The room was created without an invite code.");
      activateRoom(data);
      setMyRooms((previous) => [data, ...previous.filter((room) => room.room_id !== data.room_id)]);
    } catch (createError) {
      setAuthMessage("Could not create auction: " + getErrorMessage(createError) + ". Apply supabase/multi-room-auctions.sql first.");
    } finally {
      setRoomBusy(false);
    }
  }

  async function leaveAuctionRoom() {
    setActiveRoom(null);
    setProfile(null);
    setRoomReady(false);
    setAuctionStarted(false);
    setFranchiseOwners([]);
    lastSyncedJson.current = "";
    updateRoomUrl("");
    if (session?.user?.id) {
      const { data, error } = await supabase.rpc("list_my_auction_rooms");
      if (error) setAuthMessage("Left the room, but could not refresh your room list: " + error.message);
      else setMyRooms(data || []);
    }
  }

  async function copyRoomInvite() {
    if (!activeRoom?.join_code) return;
    const localDevelopment = isLocalDevelopmentHost();
    try {
      const invite = localDevelopment ? activeRoom.join_code : `${window.location.origin}/?room=${activeRoom.join_code}`;
      await navigator.clipboard.writeText(invite);
      setAuthMessage(localDevelopment
        ? "Join code copied. Remote players must open the deployed auction URL and enter this code."
        : "Invite link copied. Share it with the auction members.");
    } catch {
      setAuthMessage("Could not copy. Share join code " + activeRoom.join_code + " instead.");
    }
  }

  async function archiveAuctionRoom() {
    if (profile?.role !== "host" || !activeRoom || isRoomArchived) return;
    if (!roomCanArchive) {
      setAuthMessage("Finish the auction before archiving this room. Use “End auction now” to finish early.");
      return;
    }
    const confirmed = window.confirm("Archive this room? The saved auction and results will remain available to members as read-only, and bidding cannot resume.");
    if (!confirmed) return;
    setRoomBusy(true);
    setAuthMessage("");
    try {
      const { data, error } = await supabase.rpc("close_auction_room_for_room", { p_room_id: activeRoom.room_id });
      if (error) throw error;
      if (!data?.archived_at) throw new Error("The archive operation returned no archive timestamp.");
      setActiveRoom((previous) => previous?.room_id === activeRoom.room_id
        ? { ...previous, archived_at: data.archived_at }
        : previous);
      setMyRooms((previous) => previous.map((room) => room.room_id === activeRoom.room_id
        ? { ...room, status: "closed" }
        : room));
      setSyncMessage("Room archived; saved results are read-only");
      setAuthMessage("Room archived. Saved results are now read-only.");
    } catch (archiveError) {
      setAuthMessage("Could not archive room: " + getErrorMessage(archiveError));
    } finally {
      setRoomBusy(false);
    }
  }

  function speakAuctionLine(line, onComplete) {
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance === "undefined") return false;
    window.speechSynthesis.cancel();
    const announcement = new window.SpeechSynthesisUtterance(line);
    const voices = window.speechSynthesis.getVoices();
    announcement.voice = voices.find((voice) => /^en-IN$/i.test(voice.lang))
      || voices.find((voice) => /^en-GB$/i.test(voice.lang))
      || voices.find((voice) => /^en/i.test(voice.lang))
      || null;
    announcement.lang = announcement.voice?.lang || "en-IN";
    announcement.rate = 0.88;
    announcement.pitch = 0.82;
    announcement.volume = 1;
    if (onComplete) {
      let completed = false;
      const finish = () => { if (completed) return; completed = true; onComplete(); };
      announcement.onend = finish;
      announcement.onerror = finish;
    }
    window.speechSynthesis.speak(announcement);
    return true;
  }

  function announceAcceptedBid(team, amount, playerIndex = currentPlayerIndex) {
    if (!micAnnouncerEnabled || !team) return;
    const eventKey = `${playerIndex}:${team}:${amount}`;
    if (announcedBidRef.current === eventKey) return;
    announcedBidRef.current = eventKey;
    speakAuctionLine(`Bid from ${team}. ${formatBid(amount)}.`);
  }

  function testTeamSound(team) {
    teamAudioEnabledRef.current = true;
    setAudioEnabled(true);
    localStorage.setItem("ipl-auction-team-audio", "true");
    unlockAuctionAudio();
    if (!speakAuctionLine(`Sound check. Sold to ${team}.`, () => playTeamAnthem(team))) playTeamAnthem(team);
  }

  function announcePlayer(player) {
    if (!player) return;
    announcedPlayerRef.current = player.id;
    speakAuctionLine(`Now on the auction block: ${player.player_name}. ${player.specialization || "All-rounder"}, from ${player.country || "India"}. Base price ${formatBid(player.reserve_price_lakh)}.`);
  }

  useEffect(() => {
    const unlock = () => unlockAuctionAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => { window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); };
  }, []);

  useEffect(() => {
    let active = true;
    const receiveSession = (current) => {
      if (!active) return;
      const nextUserId = current?.user?.id || "";
      if (nextUserId !== authUserIdRef.current) {
        authUserIdRef.current = nextUserId;
        setActiveRoom(null);
        setProfile(null);
        setRoomReady(false);
      }
      setSession(current);
    };
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setAuthMessage(error.message);
      receiveSession(data?.session || null);
    }).catch((sessionError) => {
      if (active) setAuthMessage("Could not restore your sign-in session: " + getErrorMessage(sessionError));
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, current) => {
      receiveSession(current);
    });
    return () => { active = false; listener?.subscription?.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!session) {
      setMyRooms([]);
      return;
    }
    let active = true;
    const loadMyRooms = async () => {
      const { data, error } = await supabase.rpc("list_my_auction_rooms");
      if (!active) return;
      if (error) setAuthMessage("Could not load your auction rooms: " + error.message);
      else setMyRooms(data || []);
    };
    loadMyRooms();
    const requestedRoomCode = new URLSearchParams(window.location.search).get("room");
    if (requestedRoomCode) enterAuctionRoom(requestedRoomCode);
    return () => { active = false; };
  }, [session?.user?.id]);

  useEffect(() => {
    let active = true;
    async function loadPlayers() {
      try {
        const { data, error } = await supabase.from("players").select("*").order("list_serial", { ascending: true });
        if (!active) return;
        if (error) setError(error.message);
        else if (!data?.length) setError("No players were found in the Supabase players table.");
        else {
          const normalizedPlayers = data.map((player) => ({
            ...player,
            specialization: player.specialization || player.specialism || "",
          }));
          setPlayers(normalizedPlayers);
          setCurrentBid(getOpeningBid(normalizedPlayers[0].reserve_price_lakh));
        }
      } catch (loadError) {
        if (active) setError(getErrorMessage(loadError));
      } finally {
        if (active) setLoading(false);
      }
    }
    loadPlayers();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!session || !activeRoom) { setFranchiseOwners([]); return; }
    let active = true;
    const loadOwners = async () => {
      const { data, error } = await supabase.rpc("get_auction_room_members", { p_room_id: activeRoom.room_id });
      if (active && !error) setFranchiseOwners(data || []);
      else if (active && error) setAuthMessage("Could not load room members: " + error.message);
    };
    loadOwners();
    const interval = window.setInterval(loadOwners, 5000);
    return () => { active = false; window.clearInterval(interval); };
  }, [session?.user?.id, activeRoom?.room_id]);

  useEffect(() => {
    if (!session || !activeRoom) return;
    let active = true;
    const refreshRoomArchiveStatus = async () => {
      const { data, error } = await supabase
        .from("auction_rooms")
        .select("archived_at")
        .eq("room_id", activeRoom.room_id)
        .maybeSingle();
      if (!active) return;
      if (error) {
        setSyncMessage("Could not refresh room archive status: " + error.message);
        return;
      }
      if (!data) return;
      if (data.archived_at && !isRoomArchived) {
        setActiveRoom((previous) => previous?.room_id === activeRoom.room_id && previous.archived_at !== data.archived_at
          ? { ...previous, archived_at: data.archived_at }
          : previous);
        setMyRooms((previous) => previous.map((room) => room.room_id === activeRoom.room_id
          ? { ...room, status: "closed" }
          : room));
        setSyncMessage("Room archived; saved results are read-only");
      }
    };
    refreshRoomArchiveStatus();
    const interval = window.setInterval(refreshRoomArchiveStatus, 3000);
    return () => { active = false; window.clearInterval(interval); };
  }, [session?.user?.id, activeRoom?.room_id, isRoomArchived]);

  useEffect(() => {
    if (profile?.role === "owner" && profile.franchise) setActiveTab("live");
  }, [profile?.franchise, profile?.role]);

  useEffect(() => {
    if (!session || !activeRoom) {
      setRoomReady(false);
      return;
    }
    let active = true;
    let lastRemoteAudioState = null;
    const applyRoom = (state, emitSounds = false) => {
      if (!active || !state || !Object.keys(state).length) return;
      if (emitSounds) {
        const previous = lastRemoteAudioState;
        if (previous && state.currentPlayerIndex === previous.currentPlayerIndex
            && state.bidTeam && state.bidTeam !== previous.bidTeam) {
          if (state.bidTeam !== profileRef.current?.franchise) playBidSound();
          announceAcceptedBid(state.bidTeam, state.currentBid, state.currentPlayerIndex);
        }
        const previousResultKey = previous?.lotResult
          ? previous.lotResult.status + ":" + previous.lotResult.playerIndex
          : null;
        const nextResultKey = state.lotResult
          ? state.lotResult.status + ":" + state.lotResult.playerIndex
          : null;
        if (nextResultKey && nextResultKey !== previousResultKey) {
          if (state.lotResult.status === "UNSOLD") playUnsoldHorn();
        }
      }
      lastRemoteAudioState = {
        currentPlayerIndex: state.currentPlayerIndex,
        bidTeam: state.bidTeam,
        lotResult: state.lotResult || null
      };
      if (state.teamSetup) setTeamSetup(normalizeTeamSetup(state.teamSetup));
      if (typeof state.hasStartingLsgSquad === "boolean") {
        setHasStartingLsgSquad(state.hasStartingLsgSquad);
        setStartingSquad(state.hasStartingLsgSquad && Array.isArray(state.startingSquad) ? state.startingSquad : []);
      }
      if (Number.isInteger(state.currentPlayerIndex)) setCurrentPlayerIndex(state.currentPlayerIndex);
      if (Number.isFinite(state.currentBid)) setCurrentBid(state.currentBid);
      if (typeof state.bidTeam === "string") setBidTeam(state.bidTeam);
      if (Array.isArray(state.purchases)) setPurchases(state.purchases);
      if (Array.isArray(state.bidHistory)) setBidHistory(state.bidHistory);
      if (typeof state.hostAnnouncement === "string") setHostAnnouncement(state.hostAnnouncement);
      if (Array.isArray(state.unsoldPlayers)) setUnsoldPlayers(state.unsoldPlayers);
      if (typeof state.unsoldAuctionStarted === "boolean") setUnsoldAuctionStarted(state.unsoldAuctionStarted);
      if (Array.isArray(state.finalUnsoldAuctionPlayers)) setFinalUnsoldAuctionPlayers(state.finalUnsoldAuctionPlayers);

      if (state.bidTimer) {
        setBidTimer({ ...state.bidTimer, durationSeconds: Number(state.bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS });
        setTimerDraft(Number(state.bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS);
      }
      if (state.lotResult !== undefined) setLotResult(state.lotResult);
      if (typeof state.auctionStarted === "boolean") setAuctionStarted(state.auctionStarted);
      if (Array.isArray(state.playerOrderIds)) setPlayerOrderIds(state.playerOrderIds);
    };
    async function loadRoom() {
      try {
        const { data, error } = await supabase.from("auction_room_state").select("state").eq("room_id", activeRoom.room_id).maybeSingle();
        if (!active) return;
        if (error) {
          setSyncMessage("Shared room unavailable: " + error.message);
          setRoomReady(false);
        } else if (!data?.state) {
          setSyncMessage("Auction room state was not found. Ask the Host to recreate this room.");
          setRoomReady(false);
        } else {
          applyRoom(data.state);
          setSyncMessage("Shared auction room connected");
          setRoomReady(true);
        }
      } catch (roomError) {
        if (active) setSyncMessage("Shared room unavailable: " + getErrorMessage(roomError));
        if (active) setRoomReady(false);
      }
    }
    loadRoom();
    const channel = supabase.channel("auction-room-" + activeRoom.room_id)
      .on("postgres_changes", { event: "*", schema: "public", table: "auction_room_state", filter: "room_id=eq." + activeRoom.room_id }, (payload) => {
        const sharedState = payload.new?.state;
        if (profileRef.current?.role === "host") {
          // Host keeps setup/progression authoritative, but must accept franchise-owner bids.
          const latest = currentAuctionRef.current;
          if (sharedState
              && sharedState.currentPlayerIndex === latest.currentPlayerIndex
              && typeof sharedState.bidTeam === "string"
              && TEAMS.includes(sharedState.bidTeam)
              && sharedState.bidTeam !== latest.bidTeam
              && Number(sharedState.currentBid) >= Number(latest.currentBid)) {
            setCurrentBid(Number(sharedState.currentBid));
            setBidTeam(sharedState.bidTeam);
            playBidSound();
            announceAcceptedBid(sharedState.bidTeam, sharedState.currentBid, sharedState.currentPlayerIndex);
            if (sharedState.bidTimer) {
              setBidTimer({ ...sharedState.bidTimer, durationSeconds: Number(sharedState.bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS });
              setTimerDraft(Number(sharedState.bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS);
            }
            if (Array.isArray(sharedState.bidHistory)) setBidHistory(sharedState.bidHistory);
          }
        } else applyRoom(sharedState, true);
        setSyncMessage("Live updates connected");
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setSyncMessage("Live updates connected");
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setSyncMessage("Live updates disconnected (" + status + "). Reconnecting…");
        }
      });
    return () => { active = false; supabase.removeChannel(channel); };
  }, [session?.user?.id, activeRoom?.room_id]);

  useEffect(() => {
    if (!roomReady || !session || !activeRoom || isRoomArchived || !profile || !["host", "owner", "co_owner"].includes(profile.role)) return;
    // Hosts publish room state normally. Owners may only call the RPC for an explicit bid action.
    if (["owner", "co_owner"].includes(profile.role)) {
      if (ownerBidRequestHandled.current >= ownerBidRequestCount.current) return;
      ownerBidRequestHandled.current = ownerBidRequestCount.current;
    }
    const state = { teamSetup, currentPlayerIndex, currentBid, bidTeam, purchases, hasStartingLsgSquad, startingSquad, bidHistory, hostAnnouncement, unsoldPlayers, bidTimer, auctionStarted, playerOrderIds, lotResult, unsoldAuctionStarted, finalUnsoldAuctionPlayers };
    const stateJson = JSON.stringify(state);
    if (profile.role === "host" && stateJson === lastSyncedJson.current) return;
    lastSyncedJson.current = stateJson;
    supabase.rpc("sync_auction_room_state_for_room", { p_room_id: activeRoom.room_id, p_state: state }).then(async ({ data, error }) => {
      if (error) {
        lastSyncedJson.current = "";
        if (["owner", "co_owner"].includes(profile.role)) {
          const snapshot = pendingBidSnapshot.current;
          pendingBidSnapshot.current = null;
          setBidSubmitting(false);
          setBidMessage(/Another owner placed a bid first/i.test(error.message)
            ? "Another team bid first. The auction has been refreshed."
            : "Bid was not accepted: " + error.message);
          try {
            const { data: room, error: refreshError } = await supabase.from("auction_room_state").select("state").eq("room_id", activeRoom.room_id).maybeSingle();
            if (refreshError) throw refreshError;
            if (!room?.state) throw new Error("The shared auction state was empty.");
            const fresh = room.state;
            if (fresh.teamSetup) setTeamSetup(normalizeTeamSetup(fresh.teamSetup));
            if (Number.isInteger(fresh.currentPlayerIndex)) setCurrentPlayerIndex(fresh.currentPlayerIndex);
            if (Number.isFinite(fresh.currentBid)) setCurrentBid(fresh.currentBid);
            if (typeof fresh.bidTeam === "string") setBidTeam(fresh.bidTeam);
            if (Array.isArray(fresh.purchases)) setPurchases(fresh.purchases);
            if (Array.isArray(fresh.bidHistory)) setBidHistory(fresh.bidHistory);
            if (typeof fresh.hostAnnouncement === "string") setHostAnnouncement(fresh.hostAnnouncement);
            if (Array.isArray(fresh.unsoldPlayers)) setUnsoldPlayers(fresh.unsoldPlayers);
            if (fresh.bidTimer) {
              setBidTimer({ ...fresh.bidTimer, durationSeconds: Number(fresh.bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS });
              setTimerDraft(Number(fresh.bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS);
            }
            if (fresh.lotResult !== undefined) setLotResult(fresh.lotResult);
            if (typeof fresh.auctionStarted === "boolean") setAuctionStarted(fresh.auctionStarted);
            if (Array.isArray(fresh.playerOrderIds)) setPlayerOrderIds(fresh.playerOrderIds);
            if (typeof fresh.unsoldAuctionStarted === "boolean") setUnsoldAuctionStarted(fresh.unsoldAuctionStarted);
            if (Array.isArray(fresh.finalUnsoldAuctionPlayers)) setFinalUnsoldAuctionPlayers(fresh.finalUnsoldAuctionPlayers);
            setSyncMessage("Shared auction room refreshed");
          } catch (refreshError) {
            if (snapshot) {
              setCurrentBid(snapshot.currentBid);
              setBidTeam(snapshot.bidTeam);
              setBidTimer(snapshot.bidTimer);
            }
            setBidMessage("Bid was not accepted, and the auction could not be refreshed: " + getErrorMessage(refreshError));
            setSyncMessage("Could not refresh the shared auction room.");
          }
          return;
        }
        setSyncMessage("Sync rejected: " + error.message);
      } else {
        if (["owner", "co_owner"].includes(profile.role) && data) {
          if (Number.isFinite(data.currentBid)) setCurrentBid(data.currentBid);
          if (data.bidTeam && TEAMS.includes(data.bidTeam)) {
            setBidTeam(data.bidTeam);
            announceAcceptedBid(data.bidTeam, data.currentBid, currentPlayerIndex);
          }
          if (Array.isArray(data.bidHistory)) setBidHistory(data.bidHistory);
          if (data.bidTimer) {
            setBidTimer({ ...data.bidTimer, durationSeconds: Number(data.bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS });
            setTimerDraft(Number(data.bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS);
          }
        }
        if (["owner", "co_owner"].includes(profile.role)) {
          pendingBidSnapshot.current = null;
          setBidSubmitting(false);
          setBidMessage("");
        }
        setSyncMessage("Shared auction room connected");
      }
    }).catch((syncError) => {
      lastSyncedJson.current = "";
      if (["owner", "co_owner"].includes(profile.role)) {
        const snapshot = pendingBidSnapshot.current;
        pendingBidSnapshot.current = null;
        if (snapshot) {
          setCurrentBid(snapshot.currentBid);
          setBidTeam(snapshot.bidTeam);
          setBidTimer(snapshot.bidTimer);
        }
        setBidSubmitting(false);
        setBidMessage("Bid request failed: " + getErrorMessage(syncError));
      }
      setSyncMessage("Auction sync failed: " + getErrorMessage(syncError));
    });
  }, [roomReady, session, activeRoom?.room_id, activeRoom?.archived_at, isRoomArchived, profile, teamSetup, currentPlayerIndex, currentBid, bidTeam, purchases, hasStartingLsgSquad, startingSquad, bidHistory, hostAnnouncement, unsoldPlayers, bidTimer, auctionStarted, playerOrderIds, lotResult, unsoldAuctionStarted, finalUnsoldAuctionPlayers]);

  const auctionPlayers = useMemo(() => {
    if (unsoldAuctionStarted) return finalUnsoldAuctionPlayers.map((entry) => players.find((player) => String(player.id) === String(entry.playerId))).filter(Boolean);
    return playerOrderIds.length === players.length ? playerOrderIds.map((id) => players.find((player) => player.id === id)).filter(Boolean) : players;
  }, [unsoldAuctionStarted, finalUnsoldAuctionPlayers, playerOrderIds, players]);
  // Keep auction state persistent when the Host refreshes.

  const currentPlayer = auctionPlayers[currentPlayerIndex];
  useEffect(() => {
    if (!auctionStarted || !currentPlayer || bidTeam || lotResult) return;
    const openingBid = getOpeningBid(currentPlayer.reserve_price_lakh);
    if (currentBid !== openingBid) setCurrentBid(openingBid);
  }, [auctionStarted, currentPlayer?.id, currentPlayer?.reserve_price_lakh, bidTeam, lotResult, currentBid]);

  const playerSetOptions = useMemo(
    () => [...new Set(players.map((player) => player.set_code).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true })),
    [players]
  );
  const purchasedPlayerIds = useMemo(() => new Set(purchases.map((purchase) => String(purchase.playerId))), [purchases]);
  const unsoldPlayerIds = useMemo(() => new Set(unsoldPlayers.map((player) => String(player.playerId))), [unsoldPlayers]);
  const filteredPlayers = useMemo(() => {
    const query = playerSearch.trim().toLowerCase();
    return players.filter((player) => {
      const id = String(player.id);
      const matchesSearch = !query || [player.player_name, player.country, player.specialization, player.set_code]
        .some((value) => String(value || "").toLowerCase().includes(query));
      const matchesSet = !playerSetFilter || String(player.set_code) === playerSetFilter;
      const isSold = purchasedPlayerIds.has(id);
      const isUnsold = unsoldPlayerIds.has(id);
      const isCurrent = String(currentPlayer?.id) === id;
      const matchesStatus = playerStatusFilter === "all"
        || playerStatusFilter === "sold" && isSold
        || playerStatusFilter === "unsold" && isUnsold
        || playerStatusFilter === "current" && isCurrent
        || playerStatusFilter === "upcoming" && !isSold && !isUnsold && !isCurrent;
      return matchesSearch && matchesSet && matchesStatus;
    });
  }, [players, playerSearch, playerSetFilter, playerStatusFilter, purchasedPlayerIds, unsoldPlayerIds, currentPlayer?.id]);
  const directoryPageCount = Math.max(1, Math.ceil(filteredPlayers.length / PLAYER_DIRECTORY_PAGE_SIZE));
  const directoryPlayers = filteredPlayers.slice((playerDirectoryPage - 1) * PLAYER_DIRECTORY_PAGE_SIZE, playerDirectoryPage * PLAYER_DIRECTORY_PAGE_SIZE);
  useEffect(() => { setPlayerDirectoryPage(1); }, [playerSearch, playerSetFilter, playerStatusFilter]);
  useEffect(() => { setPlayerDirectoryPage((page) => Math.min(page, directoryPageCount)); }, [directoryPageCount]);
  const recordedSales = useMemo(() => [...startingSquad, ...purchases], [startingSquad, purchases]);
  const totalAuctionSpendLakh = useMemo(
    () => recordedSales.reduce((total, purchase) => total + Number(purchase.amountLakh || 0), 0),
    [recordedSales]
  );
  const highestSale = useMemo(
    () => recordedSales.reduce((highest, purchase) => !highest || Number(purchase.amountLakh) > Number(highest.amountLakh) ? purchase : highest, null),
    [recordedSales]
  );
  const topSpendingTeam = useMemo(
    () => TEAMS.map((team) => ({
      team,
      spend: recordedSales.filter((purchase) => purchase.team === team).reduce((total, purchase) => total + Number(purchase.amountLakh || 0), 0)
    })).sort((a, b) => b.spend - a.spend)[0],
    [recordedSales]
  );
  const visibleTeams = useMemo(() => {
    const query = teamSearch.trim().toLowerCase();
    const filtered = TEAMS.filter((team) => (!query || team.toLowerCase().includes(query))
      && (!myTeamOnly || team === profile?.franchise));
    const purse = (team) => Number(teamSetup[team]?.purse || 0);
    const squadUsed = (team) => MAX_SQUAD_SIZE - Number(teamSetup[team]?.squadSlots || 0)
      + purchases.filter((purchase) => purchase.team === team).length;
    const overseasUsed = (team) => MAX_OVERSEAS_SLOTS - Number(teamSetup[team]?.osSlots || 0)
      + purchases.filter((purchase) => purchase.team === team && !String(purchase.country || "").toLowerCase().includes("india")).length;
    if (teamSort === "purse-high") filtered.sort((a, b) => purse(b) - purse(a));
    if (teamSort === "purse-low") filtered.sort((a, b) => purse(a) - purse(b));
    if (teamSort === "squad-high") filtered.sort((a, b) => squadUsed(b) - squadUsed(a));
    if (teamSort === "overseas-high") filtered.sort((a, b) => overseasUsed(b) - overseasUsed(a));
    return filtered;
  }, [teamSearch, teamSort, myTeamOnly, profile?.franchise, teamSetup, purchases]);
  const speechVoiceAvailable = typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance !== "undefined";
  const auctionComplete = auctionStarted && currentPlayerIndex >= auctionPlayers.length;
  const unsoldAuctionComplete = unsoldAuctionStarted && auctionComplete;
  const roomCanArchive = !auctionStarted || auctionComplete;
  const biddingStatus = auctionComplete
    ? "AUCTION COMPLETE"
    : !auctionStarted
      ? "WAITING FOR HOST"
      : bidTimer.running
        ? "LIVE BIDDING"
        : bidTimer.paused
          ? "BIDDING PAUSED"
          : "BIDDING STOPPED";
  const bidNotice = lotResult || !profile?.franchise
    ? ""
    : bidMessage || (bidSubmitting
      ? "Submitting bid…"
      : !bidTimer.running
        ? "Bidding is paused or complete. The Host controls the timer."
        : getBidBlockReason(profile.franchise));

  function toggleMicAnnouncer() {
    if (!speechVoiceAvailable) return;
    if (micAnnouncerEnabled) {
      localStorage.setItem("ipl-auction-voice", "false");
      setMicAnnouncerEnabled(false);
      window.speechSynthesis?.cancel();
      return;
    }
    localStorage.setItem("ipl-auction-voice", "true");
    setMicAnnouncerEnabled(true);
    if (currentPlayer) announcePlayer(currentPlayer);
  }

  useEffect(() => {
    if (!micAnnouncerEnabled || !auctionStarted || !currentPlayer || announcedPlayerRef.current === currentPlayer.id) return;
    announcePlayer(currentPlayer);
  }, [micAnnouncerEnabled, auctionStarted, currentPlayer]);

  useEffect(() => {
    if (!lotResult) return;
    const resultKey = `${lotResult.status}:${lotResult.playerIndex}`;
    if (announcedResultRef.current === resultKey) return;
    announcedResultRef.current = resultKey;
    if (lotResult.status === "SOLD") {
      const playWinnerTheme = () => playTeamAnthem(lotResult.team);
      if (!micAnnouncerEnabled || !speakAuctionLine(`Sold to ${lotResult.team}. ${lotResult.playerName}, ${formatBid(lotResult.amountLakh)}.`, playWinnerTheme)) playWinnerTheme();
    } else if (micAnnouncerEnabled) {
      speakAuctionLine(`${lotResult.playerName} is unsold.`);
    }
  }, [micAnnouncerEnabled, lotResult]);

  useEffect(() => {
    if (unsoldAuctionComplete && finalUnsoldAuctionPlayers.length > 0) setActiveTab("teams");
  }, [unsoldAuctionComplete, finalUnsoldAuctionPlayers.length]);

  const currentSetPlayersRemaining = currentPlayer ? auctionPlayers.slice(currentPlayerIndex + 1).filter((player) => player.set_code === currentPlayer.set_code) : [];

  useEffect(() => {
    const interval = window.setInterval(() => setTimerNow(Date.now()), 250);
    return () => window.clearInterval(interval);
  }, []);

  const timerRemaining = bidTimer.running && bidTimer.deadlineMs
    ? Math.max(0, Math.ceil((bidTimer.deadlineMs - timerNow) / 1000))
    : Math.max(0, Number(bidTimer.remainingSeconds || 0));

  useEffect(() => {
    if (auctionStarted && bidTimer.running && timerRemaining >= 1 && timerRemaining <= 3 && lastTickSecondRef.current !== timerRemaining) {
      lastTickSecondRef.current = timerRemaining;
      playBombTick();
    }
    if (timerRemaining > 3 || !bidTimer.running) lastTickSecondRef.current = null;
    if (auctionStarted && bidTimer.running && bidTimer.deadlineMs && timerNow >= bidTimer.deadlineMs) {
      setBidTimer((previous) => ({ ...previous, remainingSeconds: 0, deadlineMs: null, running: false }));
    }
  }, [timerNow, auctionStarted, bidTimer.running, bidTimer.deadlineMs, timerRemaining]);

  function restartBidTimer() {
    const durationSeconds = Number(bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS;
    setBidTimer((previous) => ({ ...previous, durationSeconds, remainingSeconds: durationSeconds, deadlineMs: Date.now() + durationSeconds * 1000, running: true, paused: false }));
  }

  async function resetAuction() {
    if (profile?.role !== "host" || !activeRoom || isRoomArchived) return;
    const resetMessage = hasStartingLsgSquad
      ? "Reset this auction? This clears auction activity, then restores the LSG starting squad, its ₹46.45 Cr purse and the original slots. Team ownership selections will be kept."
      : "Start a new auction? This clears all purchases, unsold players, bids and auction progress, and restores the original purse and slot values for every team. Team ownership selections will be kept.";
    const confirmed = window.confirm(resetMessage);
    if (!confirmed) return;
    resetAuctionAnnouncements();
    setAuthBusy(true);
    const { error: resetError } = await supabase.rpc("reset_auction_room_for_room", { p_room_id: activeRoom.room_id });
    setAuthBusy(false);
    if (resetError) { setSyncMessage("Auction reset failed: " + resetError.message); window.alert("Auction reset failed. Apply supabase/multi-room-auctions.sql first. " + resetError.message); return; }
    resolvedPlayerIndex.current = -1;
    lastSyncedJson.current = "";
    setTeamSetup(hasStartingLsgSquad ? NEW_ROOM_TEAM_SETUP : INITIAL_TEAM_SETUP);
    setStartingSquad(hasStartingLsgSquad ? DEFAULT_LSG_STARTING_SQUAD : []);
    setCurrentPlayerIndex(0);
    setCurrentBid(getOpeningBid(players[0]?.reserve_price_lakh || 0));
    setBidTeam("");
    setPurchases([]);
    setBidHistory([]);
    setHostAnnouncement("");
    setAnnouncementDraft("");
    setUnsoldPlayers([]);
    setUnsoldSelectionIds([]);
    setUnsoldSelections([]);
    setUnsoldAuctionStarted(false);
    setFinalUnsoldAuctionPlayers([]);
    setUnsoldSelectionMessage("");

    setLotResult(null);
    setPlayerOrderIds([]);
    setAuctionStarted(false);
    setBidTimer({ durationSeconds: DEFAULT_BID_TIMER_SECONDS, remainingSeconds: DEFAULT_BID_TIMER_SECONDS, deadlineMs: null, running: false, paused: false });
    setTimerDraft(DEFAULT_BID_TIMER_SECONDS);
    setActiveTab("live");
    setSyncMessage("Auction reset; waiting for Host to start");
  }

  async function applyAuctionTimer() {
    if (profile?.role !== "host" || !activeRoom || isRoomArchived) return;
    const seconds = Number(timerDraft);
    if (!Number.isInteger(seconds) || seconds < MIN_BID_TIMER_SECONDS || seconds > MAX_BID_TIMER_SECONDS) {
      setAuthMessage(`Choose a whole number from ${MIN_BID_TIMER_SECONDS} to ${MAX_BID_TIMER_SECONDS} seconds.`);
      return;
    }
    setAuthBusy(true);
    const { data, error } = await supabase.rpc("set_auction_room_timer", {
      p_room_id: activeRoom.room_id,
      p_seconds: seconds
    });
    setAuthBusy(false);
    if (error) {
      setAuthMessage("Timer update failed: " + error.message);
      return;
    }
    if (!data?.bidTimer) {
      setAuthMessage("Timer update returned an incomplete room state.");
      return;
    }
    setBidTimer({ ...data.bidTimer, durationSeconds: seconds });
    setTimerDraft(seconds);
    setAuthMessage("");
  }

  function startAuction() {
    if (profile?.role !== "host" || isRoomArchived || auctionStarted || !players.length) return;
    resetAuctionAnnouncements();
    const grouped = [];
    for (const player of players) {
      const last = grouped[grouped.length - 1];
      if (!last || last.set_code !== player.set_code) grouped.push({ set_code: player.set_code, players: [player] });
      else last.players.push(player);
    }
    const shuffled = grouped.flatMap((group) => {
      const list = [...group.players];
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    });
    const durationSeconds = Number(bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS;
    setPlayerOrderIds(shuffled.map((player) => player.id));
    setCurrentPlayerIndex(0);
    setCurrentBid(getOpeningBid(shuffled[0]?.reserve_price_lakh || 0));
    setBidTeam("");
    setLotResult(null);
    resolvedPlayerIndex.current = -1;
    setAuctionStarted(true);
    setBidTimer({ durationSeconds, remainingSeconds: durationSeconds, deadlineMs: Date.now() + durationSeconds * 1000, running: true, paused: false });
    setActiveTab("live");
  }


  async function submitUnsoldSelection() {
    if (!activeRoom || isRoomArchived || !["owner", "co_owner", "host"].includes(profile?.role) || (["owner", "co_owner"].includes(profile.role) && !profile.franchise) || unsoldSelectionBusy) return;
    setUnsoldSelectionBusy(true);
    setUnsoldSelectionMessage("");
    const { data, error } = await supabase.rpc("submit_unsold_selection_for_room", {
      p_room_id: activeRoom.room_id,
      p_player_ids: unsoldSelectionIds
    });
    setUnsoldSelectionBusy(false);
    if (error) {
      setUnsoldSelectionMessage("Submission failed: " + error.message + ". Apply supabase/unsold_auction.sql in Supabase SQL Editor.");
      return;
    }
    setUnsoldSelectionMessage("Selection submitted for " + (profile.franchise || "Host participant") + " (" + unsoldSelectionIds.length + " players).");
  }

  async function refreshUnsoldSelections() {
    if (profile?.role !== "host") return;
    const { data, error } = await supabase.rpc("get_unsold_selections_for_room", { p_room_id: activeRoom.room_id });
    if (!error && Array.isArray(data)) setUnsoldSelections(data);
    else if (error) setUnsoldSelectionMessage("Host selection view unavailable: " + error.message + ". Apply supabase/unsold_auction.sql.");
  }

  useEffect(() => {
    if (profile?.role !== "host" || !auctionComplete || activeTab !== "unsold" || unsoldAuctionStarted) return;
    refreshUnsoldSelections();
    const interval = window.setInterval(refreshUnsoldSelections, 3000);
    return () => window.clearInterval(interval);
  }, [profile?.role, activeRoom?.room_id, auctionComplete, activeTab, unsoldAuctionStarted]);

  async function startUnsoldAuctionRound() {
    if (profile?.role !== "host" || !activeRoom || isRoomArchived || unsoldAuctionStarted || unsoldSelectionBusy) return;
    setUnsoldSelectionBusy(true);
    setUnsoldSelectionMessage("");
    const { data, error } = await supabase.rpc("create_unsold_auction_list_for_room", { p_room_id: activeRoom.room_id });
    setUnsoldSelectionBusy(false);
    if (error) {
      setUnsoldSelectionMessage("Final list creation failed: " + error.message + ". Apply supabase/unsold_auction.sql in Supabase SQL Editor.");
      return;
    }
    const finalList = Array.isArray(data) ? data : [];
    if (!finalList.length && !window.confirm("No franchise selected any players. Start the unsold auction round with an empty player list?")) return;
    resetAuctionAnnouncements();
    setFinalUnsoldAuctionPlayers(finalList);
    setPlayerOrderIds(finalList.map((entry) => entry.playerId));
    setCurrentPlayerIndex(0);
    setCurrentBid(getOpeningBid(players.find((player) => String(player.id) === String(finalList[0]?.playerId))?.reserve_price_lakh || 0));
    setBidTeam("");
    setLotResult(null);
    resolvedPlayerIndex.current = -1;
    setUnsoldAuctionStarted(true);
    setUnsoldSelectionMessage("Final list created: " + finalList.length + " unique players. Starting live bidding.");
    if (finalList.length) {
      const durationSeconds = Number(bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS;
      setBidTimer({ durationSeconds, remainingSeconds: durationSeconds, deadlineMs: Date.now() + durationSeconds * 1000, running: true, paused: false });
      setActiveTab("live");
    } else {
      setBidTimer((previous) => ({ ...previous, remainingSeconds: 0, deadlineMs: null, running: false, paused: false }));
      setActiveTab("unsold");
    }
  }

  function skipCurrentPlayer() {
    if (profile?.role !== "host" || isRoomArchived || !auctionStarted || !currentPlayer || lotResult) return;
    // Mark this index resolved so timer-expiry settlement cannot override the skip.
    resolvedPlayerIndex.current = currentPlayerIndex;
    setUnsoldPlayers((previous) => previous.some((player) => player.playerId === currentPlayer.id)
      ? previous
      : [...previous, { playerId: currentPlayer.id, playerName: currentPlayer.player_name, country: currentPlayer.country, reservePriceLakh: currentPlayer.reserve_price_lakh }]);
    setLotResult({ playerName: currentPlayer.player_name, status: "UNSOLD", playerIndex: currentPlayerIndex });
    setBidTimer((previous) => ({ ...previous, remainingSeconds: 0, deadlineMs: null, running: false, paused: false }));
  }

  function skipCurrentSet() {
    if (profile?.role !== "host" || isRoomArchived || !auctionStarted || !currentPlayer || lotResult) return;
    const setCode = currentPlayer.set_code; let setEndIndex = currentPlayerIndex;
    while (setEndIndex + 1 < auctionPlayers.length && auctionPlayers[setEndIndex + 1].set_code === setCode) setEndIndex += 1;
    const skipped = auctionPlayers.slice(currentPlayerIndex, setEndIndex + 1);
    setUnsoldPlayers((previous) => { const ids = new Set(previous.map((player) => player.playerId)); return [...previous, ...skipped.filter((player) => !ids.has(player.id)).map((player) => ({ playerId: player.id, playerName: player.player_name, country: player.country, reservePriceLakh: player.reserve_price_lakh }))]; });
    setLotResult(null); setBidTeam(""); setShowSetQueue(false); resolvedPlayerIndex.current = setEndIndex;
    const nextIndex = setEndIndex + 1;
    if (nextIndex < auctionPlayers.length) { const durationSeconds = Number(bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS; setCurrentPlayerIndex(nextIndex); setCurrentBid(getOpeningBid(auctionPlayers[nextIndex].reserve_price_lakh)); setBidTimer({ durationSeconds, remainingSeconds: durationSeconds, deadlineMs: Date.now() + durationSeconds * 1000, running: true, paused: false }); }
    else { setCurrentPlayerIndex(auctionPlayers.length); setActiveTab("unsold"); setBidTimer((previous) => ({ ...previous, remainingSeconds: 0, deadlineMs: null, running: false, paused: false })); }
  }

  function endAuctionEarly() {
    if (profile?.role !== "host" || isRoomArchived || !activeRoom || !auctionStarted || auctionComplete) return;
    const confirmed = window.confirm("End the auction now? The current valid high bid will be settled, and all remaining players will be marked unsold.");
    if (!confirmed) return;

    const currentLotAlreadySettled = lotResult?.playerIndex === currentPlayerIndex;
    let nextPurchases = purchases;
    let nextTeamSetup = teamSetup;
    let nextUnsoldPlayers = unsoldPlayers;

    if (currentPlayer && !currentLotAlreadySettled) {
      const openingBid = getOpeningBid(currentPlayer.reserve_price_lakh);
      if (bidTeam && currentBid >= openingBid && canSettleBid({ team: bidTeam, player: currentPlayer, amountLakh: currentBid, teamSetup, purchases })) {
        const teamSetupForBid = teamSetup[bidTeam];
        const remainingPurse = Number(teamSetupForBid?.purse);
        const costCr = currentBid / 100;
        if (teamSetupForBid && Number.isFinite(remainingPurse) && remainingPurse >= costCr) {
          nextPurchases = [...purchases, {
            team: bidTeam,
            playerId: currentPlayer.id,
            playerName: currentPlayer.player_name,
            amountLakh: currentBid,
            country: currentPlayer.country
          }];
          nextTeamSetup = {
            ...teamSetup,
            [bidTeam]: { ...teamSetupForBid, purse: (remainingPurse - costCr).toFixed(2) }
          };
        } else {
          nextUnsoldPlayers = [...unsoldPlayers, {
            playerId: currentPlayer.id,
            playerName: currentPlayer.player_name,
            country: currentPlayer.country,
            reservePriceLakh: currentPlayer.reserve_price_lakh
          }];
        }
      } else {
        nextUnsoldPlayers = [...unsoldPlayers, {
          playerId: currentPlayer.id,
          playerName: currentPlayer.player_name,
          country: currentPlayer.country,
          reservePriceLakh: currentPlayer.reserve_price_lakh
        }];
      }
    }

    const remainingPlayers = auctionPlayers.slice(currentPlayerIndex + 1);
    const knownUnsoldIds = new Set(nextUnsoldPlayers.map((player) => String(player.playerId)));
    nextUnsoldPlayers = [
      ...nextUnsoldPlayers,
      ...remainingPlayers
        .filter((player) => !knownUnsoldIds.has(String(player.id)))
        .map((player) => ({
          playerId: player.id,
          playerName: player.player_name,
          country: player.country,
          reservePriceLakh: player.reserve_price_lakh
        }))
    ];

    setPurchases(nextPurchases);
    setTeamSetup(nextTeamSetup);
    setUnsoldPlayers(nextUnsoldPlayers);
    setCurrentPlayerIndex(auctionPlayers.length);
    setLotResult(null);
    setBidTimer((previous) => ({ ...previous, remainingSeconds: 0, deadlineMs: null, running: false, paused: false }));
    setActiveTab("overview");
  }

  function toggleAuctionPause() {
    if (profile?.role !== "host" || isRoomArchived) return;
    if (bidTimer.running) {
      setBidTimer((previous) => ({ ...previous, remainingSeconds: timerRemaining, deadlineMs: null, running: false, paused: true }));
    } else if (bidTimer.paused && timerRemaining > 0) {
      setBidTimer((previous) => ({ ...previous, deadlineMs: Date.now() + timerRemaining * 1000, running: true, paused: false }));
    }
  }

  // On the first load, the host starts the first player's countdown automatically.
  useEffect(() => {
    if (profile?.role !== "host" || isRoomArchived || !auctionStarted || !roomReady || !currentPlayer || bidTimer.running || bidTimer.paused || Number(bidTimer.remainingSeconds || 0) <= 0) return;
    setBidTimer((previous) => {
      const durationSeconds = Number(previous.durationSeconds) || DEFAULT_BID_TIMER_SECONDS;
      return { ...previous, durationSeconds, remainingSeconds: durationSeconds, deadlineMs: Date.now() + durationSeconds * 1000, running: true };
    });
  }, [profile, isRoomArchived, auctionStarted, roomReady, currentPlayer, bidTimer.running, bidTimer.remainingSeconds]);

  // Host automatically resolves the lot when the shared countdown expires.
  useEffect(() => {
    if (profile?.role !== "host" || isRoomArchived || !auctionStarted || timerRemaining > 0 || resolvedPlayerIndex.current === currentPlayerIndex || !currentPlayer) return;
    resolvedPlayerIndex.current = currentPlayerIndex;
    const openingBid = getOpeningBid(currentPlayer.reserve_price_lakh);
    const hasBid = Boolean(bidTeam) && currentBid >= openingBid
      && canSettleBid({ team: bidTeam, player: currentPlayer, amountLakh: currentBid, teamSetup, purchases });
    if (hasBid) {
      const team = bidTeam;
      const setup = teamSetup[team];
      const purse = Number(setup?.purse || 0);
      const costCr = currentBid / 100;
      setPurchases((previous) => [...previous, { team, playerId: currentPlayer.id, playerName: currentPlayer.player_name, amountLakh: currentBid, country: currentPlayer.country }]);
      setTeamSetup((previous) => ({ ...previous, [team]: { ...previous[team], purse: (purse - costCr).toFixed(2) } }));
    } else {
      setUnsoldPlayers((previous) => previous.some((player) => player.playerId === currentPlayer.id) ? previous : [...previous, { playerId: currentPlayer.id, playerName: currentPlayer.player_name, country: currentPlayer.country, reservePriceLakh: currentPlayer.reserve_price_lakh }]);
    }
    const resultSoundKey = currentPlayer.id || currentPlayerIndex;
    if (lastResolvedSoundRef.current !== resultSoundKey) {
      lastResolvedSoundRef.current = resultSoundKey;
      if (!hasBid) playUnsoldHorn();
    }
    setLotResult(hasBid
      ? { playerName: currentPlayer.player_name, status: "SOLD", team: bidTeam, amountLakh: currentBid, playerIndex: currentPlayerIndex }
      : { playerName: currentPlayer.player_name, status: "UNSOLD", playerIndex: currentPlayerIndex });
    setBidTimer((previous) => ({ ...previous, remainingSeconds: 0, deadlineMs: null, running: false }));
  }, [profile, isRoomArchived, auctionStarted, bidTimer.running, timerRemaining, currentPlayerIndex, currentPlayer, currentBid, bidTeam, teamSetup, auctionPlayers]);

  // Keep the lot outcome visible for three seconds before advancing the player.
  useEffect(() => {
    if (profile?.role !== "host" || !auctionStarted || !lotResult || lotResult.playerIndex !== currentPlayerIndex) return;
    const timeout = window.setTimeout(() => {
      const nextIndex = currentPlayerIndex + 1;
      setLotResult(null);
      if (nextIndex < auctionPlayers.length) {
        setCurrentPlayerIndex(nextIndex);
        setCurrentBid(getOpeningBid(auctionPlayers[nextIndex].reserve_price_lakh));
        setBidTeam("");
        const durationSeconds = Number(bidTimer.durationSeconds) || DEFAULT_BID_TIMER_SECONDS;
        setBidTimer({ durationSeconds, remainingSeconds: durationSeconds, deadlineMs: Date.now() + durationSeconds * 1000, running: true, paused: false });
      } else { setCurrentPlayerIndex(auctionPlayers.length); setBidTimer((previous) => ({ ...previous, remainingSeconds: 0, deadlineMs: null, running: false, paused: false })); }
    }, 3000);
    return () => window.clearTimeout(timeout);
  }, [profile, auctionStarted, lotResult, currentPlayerIndex, auctionPlayers]);

  async function handleAuth(mode) {
    setAuthBusy(true);
    setAuthMessage("");
    const name = displayName.trim();
    if (mode === "signup" && !name) {
      setAuthBusy(false);
      setAuthMessage("Enter the username you want displayed during the auction.");
      return;
    }
    try {
      const result = mode === "signin"
        ? await supabase.auth.signInWithPassword({ email: authEmail.trim(), password: authPassword })
        : await supabase.auth.signUp({ email: authEmail.trim(), password: authPassword, options: { data: { display_name: name, name } } });
      if (result.error) {
        const rateLimited = result.error.status === 429 || /too many requests|rate.?limit/i.test(result.error.message);
        setAuthMessage(rateLimited
          ? "Supabase temporarily rate-limited sign-in/sign-up. Wait before retrying; guest mode can create and host auctions without email."
          : result.error.message);
        return;
      }
      if (mode === "signup" && result.data.user && result.data.session) {
        const { error: metadataError } = await supabase.auth.updateUser({ data: { display_name: name, name } });
        if (metadataError) { setAuthMessage("Signed in, but username could not be saved: " + metadataError.message); return; }
      }
      if (mode === "signup" && !result.data.session) setAuthMessage("Account created. Check your email to confirm the account before signing in.");
      else setAuthMessage(mode === "signin" ? "Signed in successfully." : "Account created successfully.");
    } catch (authError) {
      const message = getErrorMessage(authError);
      const rateLimited = authError?.status === 429 || /too many requests|rate.?limit/i.test(message);
      setAuthMessage(rateLimited
        ? "Supabase temporarily rate-limited sign-in/sign-up. Wait before retrying; guest mode can create and host auctions without email."
        : "Authentication failed: " + message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleGuestSignIn() {
    const name = guestName.trim();
    if (!name) { setAuthMessage("Choose a display name to continue as guest."); return; }
    setAuthBusy(true);
    setAuthMessage("");
    const { data, error } = await supabase.auth.signInAnonymously({ options: { data: { display_name: name } } });
    if (!error && data?.user) {
      const { error: metadataError } = await supabase.auth.updateUser({ data: { display_name: name } });
      if (metadataError) setAuthMessage("Guest signed in, but name could not be saved: " + metadataError.message);
      else setAuthMessage("Welcome, " + name + "! You joined as a guest.");
    } else setAuthMessage(error?.message || "Guest sign in failed. Check that anonymous sign-ins are enabled in Supabase.");
    setAuthBusy(false);
  }

  async function handleSignOut() {
    setAuthBusy(true);
    const { error } = await supabase.auth.signOut();
    setAuthBusy(false);
    if (error) setAuthMessage(error.message);
    else { setSession(null); setProfile(null); setActiveRoom(null); setAuthMessage("Signed out."); setActiveTab("live"); updateRoomUrl(""); }
  }

  async function handleClaimTeam(selectedTeam) {
    if (!activeRoom || isRoomArchived) { setAuthMessage(isRoomArchived ? "This auction room is archived and read-only." : "Join an auction before selecting a franchise."); return; }
    setAuthBusy(true);
    setAuthMessage("");
    try {
      const { data, error } = await supabase.rpc("claim_auction_franchise", {
        p_room_id: activeRoom.room_id,
        p_franchise: selectedTeam
      });
      if (error) {
        setAuthMessage(error.message);
        return;
      }
      setProfile(data);
      setActiveTab("live");
      setAuthMessage(selectedTeam
        ? (auctionStarted
          ? "Franchise joined: " + selectedTeam + ". You can bid with this team now."
          : (session.user.is_anonymous ? "Guest franchise claimed: " + selectedTeam + ". You can bid when the Host starts." : "Franchise claimed: " + selectedTeam))
        : "Team released. You are now spectating.");
      const { data: owners, error: ownersError } = await supabase.rpc("get_auction_room_members", { p_room_id: activeRoom.room_id });
      if (ownersError) setAuthMessage("Franchise updated, but availability could not be refreshed: " + ownersError.message);
      else if (owners) setFranchiseOwners(owners);
    } catch (claimError) {
      setAuthMessage("Could not update franchise: " + getErrorMessage(claimError));
    } finally {
      setAuthBusy(false);
    }
  }

  async function removeFranchiseOwner(userId, team) {
    if (profile?.role !== "host" || isRoomArchived) return;
    const confirmed = window.confirm("Remove " + (franchiseOwners.find((entry) => entry.user_id === userId)?.owner_name || "this owner") + " from " + team + "? They will be able to select another available team.");
    if (!confirmed) return;
    setAuthBusy(true);
    const { error } = await supabase.rpc("remove_auction_franchise_owner", {
      p_room_id: activeRoom.room_id,
      p_user_id: userId
    });
    setAuthBusy(false);
    if (error) { setAuthMessage("Could not remove owner: " + error.message); return; }
    setAuthMessage("Owner removed from " + team + ".");
    const { data } = await supabase.rpc("get_auction_room_members", { p_room_id: activeRoom.room_id });
    if (data) setFranchiseOwners(data);
  }

  async function handlePasswordReset() {
    if (!authEmail.trim()) {
      setAuthMessage("Enter your account email first, then click Forgot Password.");
      return;
    }
    setAuthBusy(true);
    setAuthMessage("");
    const { error } = await supabase.auth.resetPasswordForEmail(authEmail.trim(), {
      redirectTo: window.location.origin
    });
    setAuthBusy(false);
    setAuthMessage(error
      ? "Password reset could not be sent: " + error.message
      : "Password reset link sent. Check your email inbox (and spam folder).");
  }

  function publishHostAnnouncement() {
    if (profile?.role !== "host" || isRoomArchived) return;
    const message = announcementDraft.trim();
    if (!message) return;
    setHostAnnouncement(message);
    setAnnouncementDraft(message);
  }

  function clearHostAnnouncement() {
    if (profile?.role !== "host" || isRoomArchived) return;
    setHostAnnouncement("");
    setAnnouncementDraft("");
  }

  function updateTeamField(team, field, value) {
    if (profile?.role !== "host" || isRoomArchived || !TEAMS.includes(team)) return;
    if (!["purse", "squadSlots", "osSlots"].includes(field)) return;
    if (value !== "") {
      const number = Number(value);
      if (!Number.isFinite(number) || number < 0) return;
      if (field === "squadSlots" && (!Number.isInteger(number) || number > MAX_SQUAD_SIZE)) return;
      if (field === "osSlots" && (!Number.isInteger(number) || number > MAX_OVERSEAS_SLOTS)) return;
    }
    if (field === "squadSlots" || field === "osSlots") {
      const teamPurchases = purchases.filter((purchase) => purchase.team === team);
      const purchasedSlots = field === "squadSlots"
        ? teamPurchases.length
        : teamPurchases.filter((purchase) => !String(purchase.country || "").toLowerCase().includes("india")).length;
      const remaining = value === "" ? "" : Number(value);
      if (remaining !== "" && remaining + purchasedSlots > (field === "squadSlots" ? MAX_SQUAD_SIZE : MAX_OVERSEAS_SLOTS)) return;
      const storedValue = remaining === "" ? "" : String(remaining + purchasedSlots);
      setTeamSetup((previous) => ({ ...previous, [team]: { ...previous[team], [field]: storedValue } }));
      return;
    }
    setTeamSetup((previous) => ({ ...previous, [team]: { ...previous[team], [field]: value } }));
  }

  function exportAuctionReport() {
    const rows = [
      ["Type", "Player", "Franchise", "Amount (Lakh)", "Timestamp"],
      ...bidHistory.map((entry) => ["BID", entry.playerName, entry.team, entry.amountLakh, entry.createdAt]),
      ...startingSquad.map((entry) => ["STARTING SQUAD", entry.playerName, entry.team, entry.amountLakh, ""]),
      ...purchases.map((entry) => ["SOLD", entry.playerName, entry.team, entry.amountLakh, ""]),
      ...unsoldPlayers.map((entry) => ["UNSOLD", entry.playerName, "", "", ""])
    ];
    const csv = rows.map((row) => row.map((value) => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "ipl-auction-results.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function getBidBlockReason(team) {
    if (!team || !TEAMS.includes(team)) return "Choose a franchise before bidding.";
    const setup = teamSetup[team];
    if (!setup || setup.purse === "" || setup.squadSlots === "" || setup.osSlots === "") return "Team setup is incomplete. Ask the Host to check the squad limits.";
    if (![setup.purse, setup.squadSlots, setup.osSlots].every((value) => Number.isFinite(Number(value)))) return "Team setup contains invalid values. Ask the Host to review it.";
    if (bidTeam === team) return "Your franchise is leading; wait for another team to bid.";
    const teamPurchases = purchases.filter((purchase) => purchase.team === team);
    const squadUsed = MAX_SQUAD_SIZE - Number(setup.squadSlots || 0) + teamPurchases.length;
    const isOverseas = !String(currentPlayer.country || "").toLowerCase().includes("india");
    const overseasUsed = MAX_OVERSEAS_SLOTS - Number(setup.osSlots || 0) + teamPurchases.filter((purchase) => !String(purchase.country || "").toLowerCase().includes("india")).length;
    const proposedBid = bidTeam ? getNextBid(Number(currentBid)) : Number(currentBid);
    if (Number(setup.purse) < proposedBid / 100) return "Insufficient purse for the next bid.";
    if (squadUsed >= MAX_SQUAD_SIZE) return "Your squad is full.";
    if (isOverseas && overseasUsed >= MAX_OVERSEAS_SLOTS) return "Your overseas-player limit is full.";
    return "";
  }

  function canTeamBid(team) {
    return getBidBlockReason(team) === "";
  }

  function handleNextBid() {
    const team = profile?.franchise;
    if (!team || isRoomArchived || bidSubmitting || pendingBidSnapshot.current) return;
    const blockReason = getBidBlockReason(team);
    if (blockReason) { setBidMessage(blockReason); return; }
    setBidMessage("");
    playBidSound();
    if (["owner", "co_owner"].includes(profile.role)) {
      pendingBidSnapshot.current = { currentBid, bidTeam, bidTimer };
      setBidSubmitting(true);
    }
    const nextBid = bidTeam ? getNextBid(Number(currentBid)) : Number(currentBid);
    if (profile.role === "host") {
      announceAcceptedBid(team, nextBid, currentPlayerIndex);
      setBidHistory((previous) => [...previous, {
        playerId: currentPlayer.id,
        playerName: currentPlayer.player_name,
        playerIndex: currentPlayerIndex,
        team,
        amountLakh: nextBid,
        createdAt: new Date().toISOString()
      }]);
    }
    setBidTeam(team);
    setCurrentBid((previousBid) => bidTeam ? getNextBid(previousBid) : previousBid);
    ownerBidRequestCount.current += 1;
    restartBidTimer();
  }



  if (loading) return <div className="app shell"><div className="loadingCard">Loading auction players…</div></div>;
  if (error) return <div className="app shell"><div className="errorCard"><h2>Error loading players</h2><p>{error}</p></div></div>;
  if (!currentPlayer && !auctionComplete) return <div className="app"><div className="shell"><header className="appHeader"><div className="brand">IPL <span>MOCK AUCTION</span> 2027</div><div className="sub">THE AUCTION ROOM <span className="headerDot">●</span> LIVE MANAGEMENT CONSOLE</div></header><section className="panel"><h2>Unable to load the current auction player</h2><p className="muted">The auction state may be stuck. The Host can reset the auction room and return to the beginning.</p>{session && profile?.role === "host" && <button className="danger resetAuctionButton" disabled={authBusy} onClick={resetAuction}>↻ RESET EVERYTHING & RETURN TO START</button>}</section></div></div>;

  return (
    <div className={`app${compactMode ? " compactMode" : ""}${reduceMotion ? " reduceMotion" : ""}`}>
      <div className="shell">
        <header className="appHeader">
          <div className="brand">IPL <span>MOCK AUCTION</span> 2027</div>
          <div className="sub">THE AUCTION ROOM <span className="headerDot">●</span> LIVE MANAGEMENT CONSOLE</div>
          <div className="headerMeta"><span className="liveIndicator"></span> AUCTION CONTROL <span className="metaDivider">/</span> {players.length} PLAYERS DATABASE</div>
          <button className="displaySettingsButton" onClick={() => setShowDisplaySettings((value) => !value)} aria-expanded={showDisplaySettings}>⚙ Display</button>
          {showDisplaySettings && <div className="displaySettingsPanel"><strong>Display settings</strong><label><input type="checkbox" checked={compactMode} onChange={(event) => { setCompactMode(event.target.checked); localStorage.setItem("ipl-auction-compact", String(event.target.checked)); }} /> Compact dashboard</label><label><input type="checkbox" checked={reduceMotion} onChange={(event) => { setReduceMotion(event.target.checked); localStorage.setItem("ipl-auction-motion", String(event.target.checked)); }} /> Reduce motion</label><label><input type="checkbox" checked={micAnnouncerEnabled} onChange={toggleMicAnnouncer} disabled={!speechVoiceAvailable} /> Auction voice calls</label><button className="secondary" onClick={() => setShowSoundCheck((open) => !open)}>{showSoundCheck ? "Hide team sound check" : "Test team sounds"}</button><small>Voice, bid and result calls can be turned off here.</small></div>}
          {showSoundCheck && <section className="teamSoundCheckPanel" aria-label="Team sound check"><div><strong>TEAM SOUND CHECK</strong><small>Tap a team to hear the sold call and its winner sting.</small></div><div className="soundCheckGrid">{TEAMS.map((team) => <button key={team} type="button" style={{ "--team-color": TEAM_COLORS[team] }} onClick={() => testTeamSound(team)}><span>{team}</span><small>Test sound</small></button>)}</div></section>}
          {session && activeRoom && profile?.role === "host" && auctionStarted && !isRoomArchived && <div className="headerMeta"><button className="danger resetAuctionButton" disabled={authBusy} onClick={resetAuction}>↻ RESET THIS AUCTION</button></div>}
        </header>


        {!session ? (
          <section className="panel authPanel">
            <p className="eyebrow">AUCTION ACCESS</p><h1>Join the Auction Room</h1>
            <p className="muted">Sign in with an account, or continue as a guest to create and host an auction, join a room, claim a franchise, and bid. Guest access is temporary and tied to this browser session.</p>
            <div className="authFields"><label>Auction username<input type="text" maxLength="32" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Name shown to other owners" autoComplete="nickname" /></label><label>Email<input type="email" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></label><label>Password<input type="password" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} placeholder="Password" autoComplete="current-password" /></label></div>
            <div className="auctionButtons"><button className="primary" disabled={authBusy || !authEmail || !authPassword} onClick={() => handleAuth("signin")}>Sign In</button><button className="secondary" disabled={authBusy || !authEmail || !authPassword || !displayName.trim()} onClick={() => handleAuth("signup")}>Create Account</button></div>
            <div className="forgotPasswordRow"><button className="secondary forgotPasswordButton" disabled={authBusy || !authEmail.trim()} onClick={handlePasswordReset}>Forgot Password?</button></div>
            <div className="guestSignIn"><label>Guest display name<input type="text" maxLength="32" value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Name shown to everyone in the room" /></label><button className="secondary" disabled={authBusy || !guestName.trim()} onClick={handleGuestSignIn}>Continue as Guest</button></div>
            {authMessage && <p className="authMessage">{authMessage}</p>}
          </section>
        ) : session && activeRoom ? (
          <section className="authBar auctionRoomBar">
            <div className="activeRoomIdentity"><small>ACTIVE AUCTION</small><strong>{activeRoom.room_name}</strong><span>{session.user.user_metadata?.display_name || session.user.email || "Guest"} · {profile?.role || "participant"}{profile?.franchise ? " · " + profile.franchise : ""}</span>{session.user.is_anonymous && <span className="pill">GUEST SESSION</span>}{isRoomArchived && <span className="archivedRoomBadge">ARCHIVED · READ ONLY</span>}</div>
              <div className="roomInviteActions"><span>JOIN CODE <strong>{activeRoom.join_code}</strong></span><button className="secondary" onClick={copyRoomInvite}>{isLocalDevelopmentHost() ? "Copy join code" : "Copy invite"}</button>{profile?.role === "host" && !isRoomArchived && <><button className="danger" onClick={archiveAuctionRoom} disabled={roomBusy || authBusy || !roomCanArchive} title={roomCanArchive ? "Archive this finished room and keep its results read-only" : "Finish or end the auction before archiving"}>{roomBusy ? "Archiving…" : "End room & archive"}</button>{!roomCanArchive && <small className="roomArchiveHelp">Finish the auction before archiving.</small>}</>}<button className="secondary" onClick={leaveAuctionRoom}>Leave room</button><button className="secondary" onClick={handleSignOut}>Sign Out</button></div>
            {authMessage && <span className="authMessage">{authMessage}</span>}
          </section>
        ) : null}
        {session && activeRoom && isRoomArchived && <div className="archivedRoomNotice" role="status"><strong>ROOM ARCHIVED · READ ONLY</strong><span>The Host archived this room. Auction results are preserved; bidding and room changes are disabled.</span></div>}

        {session && !activeRoom && <section className="panel roomLobbyPanel">
          <div className="sectionHead"><div><p className="eyebrow">AUCTION ROOMS</p><h1>Create or join an auction</h1><p className="muted">Every room starts with a clean team board. The creator becomes Host; invite up to 10 franchise owners—including guests—and spectators with the room link.</p></div><button className="secondary" disabled={authBusy} onClick={handleSignOut}>Sign Out</button></div>
          <div className="roomActionsGrid">
            <form className="roomActionCard" onSubmit={(event) => { event.preventDefault(); createAuctionRoom(); }}>
              <span className="roomActionIcon">＋</span><h2>Create a new auction</h2><p className="muted">Start a fresh room with the existing player and squad data. You’ll be the Host.</p>
              <label>Auction name<input value={roomNameDraft} onChange={(event) => setRoomNameDraft(event.target.value)} maxLength={60} placeholder="e.g. Friends IPL Auction" /></label>
              <button className="primary" type="submit" disabled={roomBusy || loading}>Create Auction</button>
              {session.user.is_anonymous && <small className="roomHelpText">Guest Host: your account is temporary and tied to this browser. Keep this browser session to retain access to your auction.</small>}
            </form>
            <form className="roomActionCard" onSubmit={(event) => { event.preventDefault(); enterAuctionRoom(roomCodeDraft); }}>
              <span className="roomActionIcon">↗</span><h2>Join an auction</h2><p className="muted">Enter the Host’s 10-character invite code to watch, claim a team before the auction, or join a team as a co-owner after it starts.</p>
              <label>Room code<input value={roomCodeDraft} onChange={(event) => setRoomCodeDraft(event.target.value.toUpperCase())} maxLength={10} placeholder="A1B2C3D4E5" autoCapitalize="characters" /></label>
              <button className="secondary" type="submit" disabled={roomBusy || roomCodeDraft.trim().length !== 10}>Join Room</button>
            </form>
          </div>
          {myRooms.length > 0 && <section className="myRoomsSection"><div className="sectionHead"><div><p className="eyebrow">YOUR ROOMS</p><h2>Continue an auction</h2></div><span className="pill">{myRooms.length} ROOMS</span></div><div className="myRoomsGrid">{myRooms.map((room) => <article className="myRoomCard" key={room.room_id}><div><strong>{room.room_name}</strong><span>{room.role === "host" ? "HOST" : room.franchise || "VIEWER"} · {room.status.toUpperCase()}</span></div><code>{room.join_code}</code><button className="secondary" disabled={roomBusy} onClick={() => enterAuctionRoom(room.join_code)}>Open Room</button></article>)}</div></section>}
          {authMessage && <p className="authMessage" role="status">{authMessage}</p>}
        </section>}

        {session && activeRoom && profile?.role === "host" && franchiseOwners.some((entry) => entry.role === "owner" && entry.franchise) && <section className="panel hostOwnerTools"><div className="sectionHead"><div><p className="eyebrow">HOST CONTROLS</p><h2>Manage Franchise Owners</h2><p className="muted">Release a team if a member leaves before the auction starts.</p></div></div><div className="hostOwnerToolsList">{franchiseOwners.filter((entry) => entry.role === "owner" && entry.franchise).map((entry) => <div className="hostOwnerToolRow" key={entry.user_id}><strong>{entry.franchise}</strong><span>{entry.owner_name}</span><button className="danger" disabled={authBusy || auctionStarted || isRoomArchived} onClick={() => removeFranchiseOwner(entry.user_id, entry.franchise)}>Remove Owner</button></div>)}</div></section>}

        {session && activeRoom && !auctionStarted && profile && (
          <section className="panel teamSelectionLanding">
            <div className="sectionHead"><div><p className="eyebrow">AUCTION LOBBY</p><h1>Select Your Franchise</h1><p className="muted">Choose an open franchise or join a team with its owner as co-owner. You can bid together throughout the auction.</p></div><div className="pill">{new Set(franchiseOwners.filter((entry) => entry.franchise).map((entry) => entry.franchise)).size} / 10 TEAMS</div></div>
            <div className="selectionTeamGrid">
              {TEAMS.map((team) => {
                const teamOwners = franchiseOwners.filter((entry) => entry.franchise === team);
                const owner = teamOwners[0];
                const available = !owner || owner.user_id === session.user.id;
                const setup = teamSetup[team] || INITIAL_TEAM_SETUP[team];
                const selected = profile.franchise === team;
                const teamPurchases = purchases.filter((purchase) => purchase.team === team);
                const squadUsed = MAX_SQUAD_SIZE - Number(setup.squadSlots || 0) + teamPurchases.length;
                const overseasUsed = MAX_OVERSEAS_SLOTS - Number(setup.osSlots || 0) + teamPurchases.filter((purchase) => !String(purchase.country || "").toLowerCase().includes("india")).length;
                return <article key={team} className={selected ? "selectionTeamCard selected" : "selectionTeamCard"} style={{ "--team-color": TEAM_COLORS[team] }}>
                  <div className="selectionTeamIdentity"><span className="teamBadge selectionLogo">{team}</span><div><h3>{team}</h3><small>{owner ? (selected ? "Your franchise" : "With " + teamOwners.map((entry) => entry.owner_name).join(", ")) : "Available to claim"}</small></div><span className={owner ? "ownerBoardStatus selected" : "ownerBoardStatus"}>{owner ? `${teamOwners.length} OWNER${teamOwners.length === 1 ? "" : "S"}` : "OPEN"}</span></div>
                  <div className="selectionTeamMetrics"><div><small>{profile.role === "host" ? "PURSE LEFT · CR" : "PURSE LEFT"}</small>{profile.role === "host" ? <input className="teamSetupInput" type="number" min="0" step="0.01" aria-label={`${team} purse remaining in crore`} value={setup.purse} onChange={(event) => updateTeamField(team, "purse", event.target.value)} disabled={isRoomArchived} /> : <strong>₹{Number(setup.purse).toFixed(2)} Cr</strong>}</div><div><small>{profile.role === "host" ? "SQUAD SLOTS OPEN" : "SQUAD USED"}</small>{profile.role === "host" ? <><input className="teamSetupInput" type="number" min="0" max={MAX_SQUAD_SIZE - teamPurchases.length} step="1" aria-label={`${team} squad slots open`} value={Math.max(0, Number(setup.squadSlots) - teamPurchases.length)} onChange={(event) => updateTeamField(team, "squadSlots", event.target.value)} disabled={isRoomArchived} /><small>{squadUsed} / 25 used</small></> : <><strong>{squadUsed} / 25</strong><small>{Math.max(0, MAX_SQUAD_SIZE - squadUsed)} slots open</small></>}</div><div><small>{profile.role === "host" ? "OVERSEAS SLOTS OPEN" : "OVERSEAS USED"}</small>{profile.role === "host" ? <><input className="teamSetupInput" type="number" min="0" max={MAX_OVERSEAS_SLOTS - teamPurchases.filter((purchase) => !String(purchase.country || "").toLowerCase().includes("india")).length} step="1" aria-label={`${team} overseas slots open`} value={Math.max(0, Number(setup.osSlots) - teamPurchases.filter((purchase) => !String(purchase.country || "").toLowerCase().includes("india")).length)} onChange={(event) => updateTeamField(team, "osSlots", event.target.value)} disabled={isRoomArchived} /><small>{overseasUsed} / 8 used</small></> : <><strong>{overseasUsed} / 8</strong><small>{Math.max(0, MAX_OVERSEAS_SLOTS - overseasUsed)} slots open</small></>}</div></div>
                  {(available || selected || profile.role !== "host") && <button className={selected ? "secondary" : "primary"} disabled={authBusy || roomBusy || isRoomArchived} onClick={() => handleClaimTeam(selected ? null : team)}>{selected ? "Release " + team : owner ? "Join " + team + " as Co-owner" : "Select " + team}</button>}
                  {profile.role === "host" && owner && owner.role !== "host" && <button className="danger ownerRemoveButton" disabled={authBusy} onClick={() => removeFranchiseOwner(owner.user_id, team)}>Remove Owner</button>}
                </article>;
              })}
            </div>
            <div className="selectionLobbyFooter">
              <p>{profile.role === "host" ? (profile.franchise ? "You can participate as your selected franchise, or switch to spectating by leaving your team unclaimed." : "You are the Host and can spectate, or claim an available franchise to bid.") : (profile.franchise ? "Your franchise is selected. Waiting for the Host to start the auction." : "Choose an available franchise to join the auction as an owner.")}</p>
                {profile.role === "host" && <div className="lobbyHostActions">
                  <label className="timerSettingLabel">Bid timer (5–60 sec)<input type="number" min={MIN_BID_TIMER_SECONDS} max={MAX_BID_TIMER_SECONDS} step="1" value={timerDraft} onChange={(event) => setTimerDraft(event.target.value)} disabled={isRoomArchived} /></label>
                  <button className="secondary" disabled={authBusy || isRoomArchived || Number(timerDraft) === Number(bidTimer.durationSeconds)} onClick={applyAuctionTimer}>Apply timer</button>
                  <button className="primary startAuctionButton" disabled={authBusy || roomBusy || isRoomArchived || !roomReady || !franchiseOwners.some((entry) => entry.franchise)} onClick={startAuction}>▶ Start Auction</button>
                </div>}
            </div>
          </section>
        )}

        {session && activeRoom && auctionStarted && profile && !profile.franchise && profile.role !== "host" && (
          <section className="panel lateTeamJoin"><div className="sectionHead"><div><p className="eyebrow">JOIN THE LIVE AUCTION</p><h2>Pick a franchise to bid with</h2><p className="muted">Join an open team or become a co-owner. Co-owners share the same purse, squad and bids.</p></div><span className="pill">LIVE TEAM PICK</span></div>
            <div className="lateTeamGrid">{TEAMS.map((team) => { const people = franchiseOwners.filter((entry) => entry.franchise === team); const setup = teamSetup[team] || INITIAL_TEAM_SETUP[team]; return <article key={team} style={{ "--team-color": TEAM_COLORS[team] }}><span className="teamBadge">{team}</span><div><strong>{team}</strong><small>{people.length ? `Co-own with ${people.map((person) => person.owner_name).join(", ")}` : "Open franchise"}</small><small>₹{Number(setup.purse).toFixed(2)} Cr · {setup.squadSlots} squad slots</small></div><button className={people.length ? "secondary" : "primary"} disabled={authBusy || roomBusy || isRoomArchived} onClick={() => handleClaimTeam(team)}>{people.length ? "Join team" : "Choose team"}</button></article>; })}</div>
            {authMessage && <p className="authMessage" role="status">{authMessage}</p>}
          </section>
        )}

          {session && activeRoom && auctionStarted && (
          <section className="franchiseOwnerBoard">
              <div className="ownerBoardHead"><div><p className="eyebrow">FRANCHISE SELECTION</p><h2>Team Owners & Co-owners</h2></div><span>{new Set(franchiseOwners.filter((entry) => entry.franchise).map((entry) => entry.franchise)).size} / 10 teams selected</span></div>
            <div className="ownerBoardGrid">
              {TEAMS.map((team) => {
                const owners = franchiseOwners.filter((entry) => entry.franchise === team);
                return <div key={team} className="ownerBoardItem" style={{ "--team-color": TEAM_COLORS[team] }}><span className="teamBadge">{team}</span><div><strong>{team}</strong><small>{owners.length ? owners.map((entry) => entry.owner_name).join(", ") : "Available"}</small></div><span className={owners.length ? "ownerBoardStatus selected" : "ownerBoardStatus"}>{owners.length ? `${owners.length} OWNER${owners.length === 1 ? "" : "S"}` : "OPEN"}</span></div>;
              })}
            </div>
          </section>
        )}

        {session && activeRoom && auctionStarted && (
        <nav className={`mainNav${unsoldAuctionComplete ? " mainNavComplete" : ""}`} aria-label="Auction pages">
          {unsoldAuctionComplete ? (
            <>
              <button className={activeTab === "overview" ? "active" : ""} onClick={() => setActiveTab("overview")}><span>01</span> Overview</button>
              <button className={activeTab === "teams" ? "active" : ""} onClick={() => setActiveTab("teams")}><span>02</span> Teams</button>
              <button className={activeTab === "players" ? "active" : ""} onClick={() => setActiveTab("players")}><span>03</span> Players</button>
            </>
          ) : (
            <>
              <button className={activeTab === "overview" ? "active" : ""} onClick={() => setActiveTab("overview")}><span>01</span> Overview</button>
              <button className={activeTab === "live" ? "active" : ""} onClick={() => setActiveTab("live")}><span>02</span> Live</button>
              <button className={activeTab === "teams" ? "active" : ""} onClick={() => setActiveTab("teams")}><span>03</span> Teams</button>
              <button className={activeTab === "unsold" ? "active" : ""} onClick={() => setActiveTab("unsold")}><span>04</span> Unsold</button>
              <button className={activeTab === "players" ? "active" : ""} onClick={() => setActiveTab("players")}><span>05</span> Players</button>
            </>
          )}
        </nav>)}

        {session && activeRoom && auctionStarted && activeTab === "overview" && (
          <main><section className="panel auctionOverviewPage">
            <div className="sectionHead"><div><p className="eyebrow">AUCTION SNAPSHOT</p><h1>Room Overview</h1><p className="muted">Sales, spending and recent bids at a glance.</p></div><button className="secondary" onClick={exportAuctionReport} disabled={!bidHistory.length && !purchases.length && !startingSquad.length && !unsoldPlayers.length}>⇩ Export CSV</button></div>
            <div className="auctionAnalyticsGrid" aria-label="Auction statistics">
              <article><span>PLAYERS ACQUIRED</span><strong>{recordedSales.length}</strong><small>starting squad + auction sales</small></article><article><span>UNSOLD</span><strong>{unsoldPlayers.length}</strong><small>awaiting review</small></article>
              <article><span>VALID BIDS</span><strong>{bidHistory.length}</strong><small>recorded in auction</small></article><article><span>TOTAL SPEND</span><strong>{formatBid(totalAuctionSpendLakh)}</strong><small>across all franchises</small></article>
              <article><span>HIGHEST SALE</span><strong>{highestSale ? formatBid(highestSale.amountLakh) : "—"}</strong><small>{highestSale?.playerName || "No completed sales"}</small></article><article><span>TOP SPENDER</span><strong>{topSpendingTeam?.spend ? topSpendingTeam.team : "—"}</strong><small>{topSpendingTeam?.spend ? formatBid(topSpendingTeam.spend) + " committed" : "No spend recorded"}</small></article>
            </div>
            <section className="recentBidsPanel"><div className="recentBidsHead"><div><h2>Recent Bids</h2><p className="muted">Latest accepted offers across the room.</p></div><span>{bidHistory.length} TOTAL</span></div>
              {bidHistory.length ? <div className="recentBidsList">{bidHistory.slice(-8).reverse().map((entry, index) => <div className="recentBidRow" key={`${entry.createdAt || "bid"}-${entry.playerId || entry.playerIndex}-${index}`}><div><strong>{entry.playerName || "Player"}</strong><small>{entry.team} · {entry.createdAt && Number.isFinite(Date.parse(entry.createdAt)) ? new Date(entry.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Time unavailable"}</small></div><span>{formatBid(entry.amountLakh)}</span></div>)}</div> : <p className="analyticsEmpty">No bid events have been recorded for this auction yet.</p>}
            </section>
          </section></main>
        )}

        {session && activeRoom && auctionStarted && activeTab === "live" && profile && (
          <main>
            {auctionComplete ? <section className="panel livePanel"><p className="eyebrow">MAIN AUCTION COMPLETE</p><h1>All {players.length} Players Have Been Auctioned</h1><p className="muted">The main auction has finished. Review the unsold list and proceed with the unsold auction round.</p><div className="auctionButtons"><button className="primary" onClick={() => setActiveTab("unsold")}>View Unsold Auction Round · {unsoldPlayers.length} Players</button><button className="secondary" onClick={() => setActiveTab("teams")}>Team Overview</button><button className="secondary" onClick={() => setActiveTab("overview")}>{profile.role === "host" ? "End Auction · View Results" : "View Results"}</button></div></section> : currentPlayer && (
            <section className="panel livePanel">
              <div className="sectionHead"><div><p className="eyebrow">LIVE PLAYER NOMINATION</p><h1>On the Auction Block</h1><p className="muted">Player {currentPlayerIndex + 1} of {players.length} · Set {currentPlayer.set_code}</p></div><div className={bidTimer.running ? "pill livePill" : "pill pausedPill"}><span className={bidTimer.running ? "liveIndicator" : "pausedIndicator"}></span> {biddingStatus}</div></div>
              <div className="auctionProgress" aria-label={`${currentPlayerIndex} of ${players.length} players completed`}><div><span>AUCTION PROGRESS</span><strong>{currentPlayerIndex}/{players.length} <small>players completed</small></strong></div><div className="auctionProgressTrack"><i style={{ width: `${players.length ? Math.min(100, currentPlayerIndex / players.length * 100) : 0}%` }} /></div></div>
              {hostAnnouncement && <aside className="hostAnnouncementBanner" role="status"><span>HOST ANNOUNCEMENT</span><p>{hostAnnouncement}</p></aside>}
              {profile.role === "host" && <section className="hostAnnouncementComposer">
                <label htmlFor="host-announcement">Broadcast to everyone</label>
                <textarea id="host-announcement" maxLength={240} rows={2} value={announcementDraft} onChange={(event) => setAnnouncementDraft(event.target.value)} placeholder="Share a quick update with all auction participants…" disabled={isRoomArchived} />
                <div><small>{announcementDraft.length}/240 characters</small><button className="primary" onClick={publishHostAnnouncement} disabled={isRoomArchived || !announcementDraft.trim() || announcementDraft.trim() === hostAnnouncement}>Publish announcement</button>{hostAnnouncement && <button className="secondary" onClick={clearHostAnnouncement} disabled={isRoomArchived}>Clear</button>}</div>
              </section>}
              <div className="micAnnouncerControls">
                <div className={micAnnouncerEnabled ? "micSignal micSignalLive" : "micSignal"} aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
                <div className="micStatus"><strong>{!speechVoiceAvailable ? "VOICE NOT AVAILABLE" : micAnnouncerEnabled ? "AUCTIONEER LIVE" : "AUCTIONEER OFF"}</strong><span>{!speechVoiceAvailable ? "This browser has no speech voice" : micAnnouncerEnabled ? "Player, bid and sold calls enabled" : "Turn on player, bid and sold calls"}</span></div>
                <div className="micActions">
                  <button className={audioEnabled ? "micToggle active" : "micToggle"} onClick={toggleTeamAudio} aria-pressed={audioEnabled}>{audioEnabled ? "♫ Team themes on" : "♫ Team themes off"}</button>
                  <button className={micAnnouncerEnabled ? "micToggle active" : "micToggle"} onClick={toggleMicAnnouncer} aria-pressed={micAnnouncerEnabled} disabled={!speechVoiceAvailable}>{micAnnouncerEnabled ? "◉ Voice On" : "◉ Enable Voice"}</button>
                  <button className="secondary micReplay" onClick={() => announcePlayer(currentPlayer)} disabled={!speechVoiceAvailable}>{"▶ Announce Player"}</button>
                </div>
              </div>
              <div className="playerCard playerCardReveal" key={currentPlayer.id} style={{ "--team-color": TEAM_COLORS[bidTeam] }}><PlayerPortrait player={currentPlayer} /><div className="playerInfo"><span className="playerTag">{currentPlayer.specialization || "PLAYER"} · {currentPlayer.country || "COUNTRY"}</span><h2>{currentPlayer.player_name}</h2><p>{currentPlayer.country} <span className="bulletSep">•</span> {currentPlayer.specialization} <span className="bulletSep">•</span> Age {currentPlayer.age || "—"}</p><div className="basePrice">BASE PRICE <strong>{formatBid(currentPlayer.reserve_price_lakh)}</strong></div></div></div>
              <section className="bidTimerPanel" aria-label="Auction timer">
                <div className="timerDisplay">
                  <span className="timerEyebrow">LOT COUNTDOWN</span>
                  <strong className={timerRemaining <= Math.min(3, bidTimer.durationSeconds) ? "timerUrgent" : ""}>{String(Math.floor(timerRemaining / 60)).padStart(2, "0")}:{String(timerRemaining % 60).padStart(2, "0")}</strong>
                  <span className={bidTimer.running ? "timerState timerStateLive" : "timerState"}><i></i>{bidTimer.running ? (timerRemaining === 0 ? "TIME UP" : "BIDDING LIVE") : bidTimer.paused ? "PAUSED" : "STOPPED"}</span>
                </div>
                {profile.role === "host" && <div className="timerHostControls">
                  <div className="timerControlHeading"><div><strong>Host controls</strong><small>Set the time allowed for every bid</small></div><span className="timerDurationBadge">{bidTimer.durationSeconds}s rounds</span></div>
                  <div className="timerControlActions">
                    <label className="timerSettingLabel">Seconds per bid<input type="number" min={MIN_BID_TIMER_SECONDS} max={MAX_BID_TIMER_SECONDS} step="1" value={timerDraft} onChange={(event) => setTimerDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") applyAuctionTimer(); }} disabled={isRoomArchived} /></label>
                    <button className="primary applyTimerButton" onClick={applyAuctionTimer} disabled={isRoomArchived || authBusy || Number(timerDraft) === Number(bidTimer.durationSeconds)}>{authBusy ? "Applying…" : "Apply timer"}</button>
                    <button className={bidTimer.paused ? "primary" : "secondary"} onClick={toggleAuctionPause} disabled={isRoomArchived || !auctionStarted || (!bidTimer.running && !bidTimer.paused)}>{bidTimer.paused ? "▶ Resume" : "Ⅱ Pause"}</button>
                    <details className="moreHostActions"><summary>More actions <span>⌄</span></summary><div><button className="danger" onClick={endAuctionEarly} disabled={isRoomArchived}>End auction now</button><button className="secondary" onClick={skipCurrentPlayer} disabled={isRoomArchived || Boolean(lotResult)}>Skip this player</button><button className="secondary" onClick={skipCurrentSet} disabled={isRoomArchived || Boolean(lotResult)}>Skip this set</button><button className="danger" onClick={resetAuction} disabled={isRoomArchived}>Reset this auction</button></div></details>
                  </div>
                </div>}
                <p className="timerHelperText">Every valid bid resets the countdown to {bidTimer.durationSeconds} seconds. {profile.role === "host" ? "Timer changes apply to everyone in this room." : "The host controls the timer."}</p>
              </section>
              <div className="bidBox"><div className="bidLabel">{bidTeam ? "CURRENT BID" : "BASE PRICE / OPENING BID"}</div><div className="amount">{formatBid(currentBid)}</div>{bidTeam ? <><div className="bidBy">Leading franchise</div><div className="bidTeamSelect" style={{ "--team-color": TEAM_COLORS[bidTeam] }}><span className="teamBadge">{bidTeam}</span><span className="leadingFranchise">{bidTeam}</span></div></> : <div className="bidBy">No bids yet</div>}</div>
              {lotResult && <div className={lotResult.status === "SOLD" ? "lotResultBanner lotSold" : "lotResultBanner lotUnsold"}><strong>{lotResult.status === "SOLD" ? "SOLD!" : "UNSOLD"}</strong><span>{lotResult.playerName}{lotResult.status === "SOLD" ? " — " + lotResult.team + " wins at " + formatBid(lotResult.amountLakh) : " — no bids received"}</span><small>Next player in 3 seconds…</small></div>}
              <div className="auctionButtons">{Boolean(profile.franchise) && <button className="primary bidButton" onClick={handleNextBid} disabled={isRoomArchived || !roomReady || bidSubmitting || !canTeamBid(profile.franchise) || !bidTimer.running || Boolean(lotResult)}>＋ Place Bid · {profile.franchise}</button>}<button className="secondary" onClick={() => setShowSetQueue((previous) => !previous)}>{showSetQueue ? "Hide" : "Show"} Remaining Players in Set {currentPlayer.set_code} · {currentSetPlayersRemaining.length}</button></div>
              {bidNotice && <p className="bidAvailabilityMessage" role="status">{bidNotice}</p>}
              {showSetQueue && <section className="unsoldPlayersPanel setQueuePanel"><h3>Yet to Come · Set {currentPlayer.set_code}</h3>{currentSetPlayersRemaining.length === 0 ? <p className="unsoldEmpty">No more players remain in this set.</p> : <div className="unsoldPlayersList">{currentSetPlayersRemaining.map((player) => <div className="unsoldPlayerRow" key={player.id}><PlayerPortrait player={player} compact /><div className="playerListInfo"><strong>{player.player_name}</strong><small>{player.country || "Country unavailable"} · {player.specialization || "Player"} · Base price {formatBid(player.reserve_price_lakh)}</small></div><span>UP NEXT</span></div>)}</div>}</section>}
              <div className="auctionFootnote">{syncMessage}</div>
            </section>)}
          </main>
        )}

        {session && activeRoom && auctionStarted && activeTab === "players" && (
          <main>
            <section className="panel playerDirectoryPanel">
              <div className="sectionHead">
                <div><p className="eyebrow">PLAYER SCOUTING</p><h1>Player Directory</h1><p className="muted">Search all {players.length} players and track their auction status.</p></div>
                <div className="pill">{filteredPlayers.length} MATCHING</div>
              </div>
              <div className="directoryFilters">
                <label className="directorySearch">Search<input type="search" value={playerSearch} onChange={(event) => setPlayerSearch(event.target.value)} placeholder="Name, country, role, or set…" /></label>
                <label>Set<select value={playerSetFilter} onChange={(event) => setPlayerSetFilter(event.target.value)}><option value="">All sets</option>{playerSetOptions.map((setCode) => <option key={setCode} value={setCode}>{setCode}</option>)}</select></label>
                <label>Status<select value={playerStatusFilter} onChange={(event) => setPlayerStatusFilter(event.target.value)}><option value="all">All players</option><option value="upcoming">Upcoming</option><option value="current">On the block</option><option value="sold">Sold</option><option value="unsold">Unsold</option></select></label>
                <button className="secondary directoryReset" onClick={() => { setPlayerSearch(""); setPlayerSetFilter(""); setPlayerStatusFilter("all"); }} disabled={!playerSearch && !playerSetFilter && playerStatusFilter === "all"}>Reset filters</button>
              </div>
              {filteredPlayers.length === 0
                ? <div className="directoryEmpty"><strong>No players match these filters.</strong><span>Try a different name, set, or auction status.</span></div>
                : <div className="playerDirectoryGrid">
                  {directoryPlayers.map((player) => {
                    const id = String(player.id);
                    const sale = purchases.find((purchase) => String(purchase.playerId) === id);
                    const isUnsold = unsoldPlayerIds.has(id);
                    const isCurrent = String(currentPlayer?.id) === id;
                    const status = sale ? "SOLD · " + sale.team : isCurrent ? "ON THE BLOCK" : isUnsold ? "UNSOLD" : "UPCOMING";
                    return <article className="directoryPlayerCard" key={player.id}>
                      <div className="playerDirectoryAvatar" aria-hidden="true">{String(player.player_name || "PL").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</div>
                      <div className="directoryPlayerInfo"><strong>{player.player_name}</strong><span>{player.country || "Country unavailable"} · {player.specialization || "Player"} · Set {player.set_code || "—"}</span><small>{sale ? "Winning bid " + formatBid(sale.amountLakh) : "Base price " + formatBid(player.reserve_price_lakh)}</small></div>
                      <span className={"directoryPlayerStatus" + (sale ? " sold" : isCurrent ? " current" : isUnsold ? " unsold" : "")}>{status}</span>
                    </article>;
                  })}
                </div>}
              {filteredPlayers.length > 0 && <div className="directoryPagination">
                <span>Showing {(playerDirectoryPage - 1) * PLAYER_DIRECTORY_PAGE_SIZE + 1}–{Math.min(playerDirectoryPage * PLAYER_DIRECTORY_PAGE_SIZE, filteredPlayers.length)} of {filteredPlayers.length}</span>
                {directoryPageCount > 1 && <div><button className="secondary" onClick={() => setPlayerDirectoryPage((page) => Math.max(1, page - 1))} disabled={playerDirectoryPage === 1}>← Previous</button><strong>Page {playerDirectoryPage} / {directoryPageCount}</strong><button className="secondary" onClick={() => setPlayerDirectoryPage((page) => Math.min(directoryPageCount, page + 1))} disabled={playerDirectoryPage === directoryPageCount}>Next →</button></div>}
              </div>}
            </section>
          </main>
        )}

        {session && activeRoom && auctionStarted && activeTab === "unsold" && auctionComplete && !unsoldAuctionStarted && (
          <main>
            <section className="panel unsoldSelectionPanel">
              <div className="sectionHead"><div><p className="eyebrow">UNSOLD AUCTION ROUND</p><h1>Team Player Selection</h1><p className="muted">Each franchise may select up to 10 players from the unsold list. Participation is optional; teams can submit zero players.</p></div><div className="pill">{unsoldPlayers.length} AVAILABLE</div></div>
              {(["owner", "host"].includes(profile?.role)) && (
                <div className="unsoldOwnerSelection">
                  <h3>{profile.franchise || "HOST PARTICIPANT"} · Choose up to 10 players</h3>
                  <div className="unsoldPlayersList">
                    {unsoldPlayers.map((player) => {
                      const id = String(player.playerId);
                      const checked = unsoldSelectionIds.includes(id);
                      return <label className="unsoldPlayerRow unsoldSelectRow" key={id}>
                        <PlayerPortrait player={players.find((record) => String(record.id) === id) || player} compact /><div className="playerListInfo"><strong>{player.playerName}</strong><small>{player.country || "Country unavailable"} · Base price {formatBid(player.reservePriceLakh)}</small></div>
                        <input type="checkbox" checked={checked} disabled={isRoomArchived || (!checked && unsoldSelectionIds.length >= 10) || unsoldSelectionBusy} onChange={(event) => setUnsoldSelectionIds((previous) => event.target.checked ? [...previous, id] : previous.filter((item) => item !== id))}/>
                      </label>;
                    })}
                  </div>
                  <p className="muted">{unsoldSelectionIds.length}/10 selected. You may leave the selection empty to skip this round.</p>
                  <button className="primary" disabled={isRoomArchived || unsoldSelectionBusy} onClick={submitUnsoldSelection}>{unsoldSelectionBusy ? "Submitting…" : "Submit " + unsoldSelectionIds.length + " Selections"}</button>
                </div>
              )}
              {profile?.role === "host" && (
                <div className="unsoldHostSelection">
                  <h3>Franchise submissions · {unsoldSelections.length}</h3>
                  {unsoldSelections.length ? <div className="unsoldPlayersList">{unsoldSelections.map((entry) => <div className="unsoldPlayerRow" key={entry.franchise}><div><strong>{entry.franchise}</strong><small>{Array.isArray(entry.selected_player_ids) ? entry.selected_player_ids.length : 0} players submitted</small></div><span>SUBMITTED</span></div>)}</div> : <p className="unsoldEmpty">No submissions yet. Owners may submit their selections or opt out.</p>}
                  <button className="primary" disabled={isRoomArchived || unsoldSelectionBusy} onClick={startUnsoldAuctionRound}>▶ Start Unsold Auction</button>
                </div>
              )}
              {unsoldSelectionMessage && <p className="auctionFootnote">{unsoldSelectionMessage}</p>}
            </section>
          </main>
        )}
        {session && activeRoom && auctionStarted && activeTab === "unsold" && auctionComplete && unsoldAuctionStarted && (
          <main><section className="panel"><div className="sectionHead"><div><p className="eyebrow">FINAL UNSOLD AUCTION LIST</p><h1>Unsold Auction Players</h1><p className="muted">Host created list with duplicate player IDs removed.</p></div><div className="pill">{finalUnsoldAuctionPlayers.length} PLAYERS</div></div>
          {finalUnsoldAuctionPlayers.length ? <div className="unsoldPlayersList">{finalUnsoldAuctionPlayers.map((player) => <div className="unsoldPlayerRow" key={player.playerId}><PlayerPortrait player={players.find((record) => String(record.id) === String(player.playerId)) || player} compact /><div className="playerListInfo"><strong>{player.playerName}</strong><small>{player.country || "Country unavailable"} · Base price {formatBid(player.reservePriceLakh)}</small></div><span>READY</span></div>)}</div> : <p className="unsoldEmpty">No players were selected for this round.</p>}
          </section></main>
        )}
        {session && activeRoom && auctionStarted && activeTab === "unsold" && !(auctionComplete && unsoldAuctionStarted) && (
          <main>
            <section className="panel">
              <div className="sectionHead"><div><p className="eyebrow">LOT RESULTS</p><h1>Unsold Players</h1><p className="muted">Players with no bids at timer expiry are listed here.</p></div><div className="pill">{unsoldPlayers.length} UNSOLD</div></div>
              <section className="unsoldPlayersPanel">
                {unsoldPlayers.length === 0
                  ? <p className="unsoldEmpty">No unsold players yet. They will appear here automatically when a player’s timer expires without a bid.</p>
                  : <div className="unsoldPlayersList">{unsoldPlayers.map((player, index) => <div className="unsoldPlayerRow" key={player.playerId || index}><PlayerPortrait player={players.find((record) => String(record.id) === String(player.playerId)) || player} compact /><div className="playerListInfo"><strong>{player.playerName}</strong><small>{player.country || "Country unavailable"} · Base price {formatBid(player.reservePriceLakh)}</small></div><span>UNSOLD</span></div>)}</div>}
              </section>
            </section>
          </main>
        )}

        {session && activeRoom && auctionStarted && activeTab === "teams" && (
          <main>
            <section className="panel">
              <div className="sectionHead"><div><p className="eyebrow">FRANCHISE DASHBOARD</p><h1>Team Overview</h1><p className="muted">Purse and roster usage for all ten franchises. Maximum squad size: 25, including up to 8 overseas players.{profile.role === "host" ? " Host edits save to the shared room automatically." : ""}</p></div><div className="dashboardActions"><div className="pill">10 FRANCHISES</div><button className="secondary" onClick={exportAuctionReport} disabled={!bidHistory.length && !purchases.length && !startingSquad.length && !unsoldPlayers.length}>⇩ Export CSV</button></div></div>
              <div className="teamToolbar">
                <label className="teamSearchField">Find franchise<input type="search" value={teamSearch} onChange={(event) => setTeamSearch(event.target.value)} placeholder="Search CSK, RCB, MI…" /></label>
                <label className="teamSortField">Rank by<select value={teamSort} onChange={(event) => setTeamSort(event.target.value)}><option value="default">Default order</option><option value="purse-high">Highest purse</option><option value="purse-low">Lowest purse</option><option value="squad-high">Most squad used</option><option value="overseas-high">Most overseas used</option></select></label>
                <button type="button" className={myTeamOnly ? "secondary teamMineFilter active" : "secondary teamMineFilter"} onClick={() => setMyTeamOnly((value) => !value)} disabled={!profile.franchise} aria-pressed={myTeamOnly}>★ My franchise</button>
                <span className="pill teamResultCount">{visibleTeams.length} / 10 TEAMS</span>
              </div>
              {visibleTeams.length === 0 && <div className="directoryEmpty teamEmpty"><strong>No franchise matches.</strong><span>Change the search or switch off the My franchise filter.</span></div>}
              <div className="teamGrid">
                {visibleTeams.map((team) => {
                  const teamPurchases = purchases.filter((purchase) => purchase.team === team);
                  const squadUsed = MAX_SQUAD_SIZE - Number(teamSetup[team].squadSlots || 0) + teamPurchases.length;
                  const overseasUsed = MAX_OVERSEAS_SLOTS - Number(teamSetup[team].osSlots || 0) + teamPurchases.filter((purchase) => !String(purchase.country || "").toLowerCase().includes("india")).length;
                  const isConfigured = teamSetup[team].purse !== "" && teamSetup[team].squadSlots !== "" && teamSetup[team].osSlots !== "";
                  return (
                    <article key={team} className={team === profile.franchise ? "teamCard myTeamCard" : "teamCard"} style={{ "--team-color": TEAM_COLORS[team] }}>
                      <div className="teamCardHead">
                        <span className="teamBadge">{team}</span>
                        <div className="teamIdentity"><h3>{team}</h3><span className="teamCaption">FRANCHISE</span></div>
                        <span className={isConfigured ? "teamStatus teamStatusReady" : "teamStatus"}>{isConfigured ? "READY" : "SETUP"}</span>
                      </div>
                      <div className="teamMetrics">
                        <div className="teamMetric purseMetric"><span>PURSE REMAINING</span>{profile.role === "host" ? <input className="teamSetupInput" type="number" min="0" step="0.01" aria-label={`${team} purse remaining in crore`} value={teamSetup[team].purse} onChange={(event) => updateTeamField(team, "purse", event.target.value)} disabled={isRoomArchived} /> : <strong>{teamSetup[team].purse === "" ? "—" : `₹${Number(teamSetup[team].purse).toFixed(2)}`}<small>{teamSetup[team].purse === "" ? "" : "Cr"}</small></strong>}</div>
                        <div className="teamMetric"><span>{profile.role === "host" ? "SQUAD SLOTS OPEN" : "SQUAD USED"}</span>{profile.role === "host" ? <><input className="teamSetupInput" type="number" min="0" max={MAX_SQUAD_SIZE - teamPurchases.length} step="1" aria-label={`${team} squad slots open`} value={Math.max(0, Number(teamSetup[team].squadSlots) - teamPurchases.length)} onChange={(event) => updateTeamField(team, "squadSlots", event.target.value)} disabled={isRoomArchived} /><small>{squadUsed} / 25 used</small></> : <><strong>{squadUsed}<small>/ 25</small></strong><small>{Math.max(0, MAX_SQUAD_SIZE - squadUsed)} slots open</small></>}</div>
                        <div className="teamMetric"><span>{profile.role === "host" ? "OVERSEAS SLOTS OPEN" : "OVERSEAS USED"}</span>{profile.role === "host" ? <><input className="teamSetupInput" type="number" min="0" max={MAX_OVERSEAS_SLOTS - teamPurchases.filter((purchase) => !String(purchase.country || "").toLowerCase().includes("india")).length} step="1" aria-label={`${team} overseas slots open`} value={Math.max(0, Number(teamSetup[team].osSlots) - teamPurchases.filter((purchase) => !String(purchase.country || "").toLowerCase().includes("india")).length)} onChange={(event) => updateTeamField(team, "osSlots", event.target.value)} disabled={isRoomArchived} /><small>{overseasUsed} / 8 used</small></> : <><strong>{overseasUsed}<small>/ 8</small></strong><small>{Math.max(0, MAX_OVERSEAS_SLOTS - overseasUsed)} slots open</small></>}</div>
                      </div>
                      {(() => {
                        const initialSquad = [
                          ...getInitialTeamSquad(team),
                          ...(team === "LSG" ? startingSquad.map((player) => ({
                            ...player,
                            valueLakh: player.amountLakh,
                            isAuctionBuy: true
                          })) : [])
                        ];
                        const combinedSquad = [
                          ...initialSquad,
                          ...teamPurchases.map((purchase) => ({
                            playerName: purchase.playerName,
                            valueLakh: purchase.amountLakh,
                            country: purchase.country,
                            playerId: purchase.playerId,
                            isAuctionBuy: true
                          }))
                        ];
                        return <details className="teamPurchasesDropdown">
                          <summary><span>Team Squad</span><span className="purchaseCount">{combinedSquad.length}</span><span className="summaryChevron">⌄</span></summary>
                          <div className="teamPurchasesList">
                            {combinedSquad.length === 0
                              ? <div className="emptyPurchases"><span className="emptyPurchaseIcon">＋</span><p>Squad not added yet</p><small>Squad players and auction buys will appear here</small></div>
                              : combinedSquad.map((player, index) => {
                                const isIndian = String(player.country || "").toLowerCase().includes("india");
                                const normalizedName = String(player.playerName || "").toLowerCase().replace(/[^a-z0-9]/g, "");
                                const playerRecord = players.find((record) => player.playerId && String(record.id) === String(player.playerId))
                                  || players.find((record) => String(record.player_name || "").toLowerCase().replace(/[^a-z0-9]/g, "") === normalizedName)
                                  || player;
                                return <div className="teamPurchaseRow" key={player.playerId || player.playerName + "-" + index}>
                                  <PlayerPortrait player={playerRecord} compact />
                                  <div className="purchasePlayerInfo">
                                    <strong>{player.playerName}</strong>
                                    <span className={isIndian ? "playerNationality indian" : "playerNationality overseas"}>{isIndian ? "INDIAN" : "OVERSEAS"}</span>
                                    {player.isAuctionBuy && <span className="auctionBuyTag">AUCTION BUY</span>}
                                  </div>
                                  <div className="purchasePrice"><small>{player.isAuctionBuy ? "WINNING BID" : "SQUAD VALUE"}</small><strong>{formatBid(player.valueLakh)}</strong></div>
                                </div>;
                              })}
                          </div>
                        </details>;
                      })()}
                    </article>
                  );
                })}
              </div>
            </section>
          </main>
        )}
        {session && <footer><span>IPL MOCK AUCTION 2027</span><span>AUCTION CONTROL CONSOLE <b>•</b> BUILD 0.3</span></footer>}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);

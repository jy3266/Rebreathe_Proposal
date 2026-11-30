// The three friends. The Unreal level has a bear, a cat and an owl; the child picks one on the
// choice screen. In 함께 걷기 the friend waits at the end of the treasure hunt (and talks with the
// child all along: Worker /chat `character`, /tts `character`); in 대화 하기 it stands facing the child.
//
// GAME_LINES are said when something happens in the walk game (bada-chat.js announce()).

export const FRIENDS = {
  bear: {
    emoji: '🐻',
    name: { ko: '포근이', en: 'Cozy' },
    kind: { ko: '곰', en: 'bear' },
    about: { ko: '다정한 하늘색 할아버지 곰', en: 'A kind, sky-blue grandpa bear' },
    color: '#5aa9e6',
    // opening.walk: the friend waits at the end of the treasure hunt; opening.talk: face to face.
    opening: {
      walk: {
        ko: '허허, 안녕! 나는 할아버지 곰 포근이란다. 공원에 숨은 선물을 다 모으면 우리 만날 수 있어. 걸으면서 오늘 있었던 일 들려줄래?',
        en: "Hello there! I'm Grandpa Cozy the bear. Find all the treats hidden in the park, and we'll meet. Tell me about your day as you walk?",
      },
      talk: {
        ko: '허허, 안녕! 나는 할아버지 곰 포근이란다. 이렇게 마주 보니 참 반갑구나. 오늘 너한테는 어떤 일이 있었니?',
        en: "Hello there! I'm Grandpa Cozy the bear. How lovely to see you. So, how was your day?",
      },
    },
  },
  cat: {
    emoji: '🐱',
    name: { ko: '살랑이', en: 'Breezy' },
    kind: { ko: '고양이', en: 'cat' },
    about: { ko: '머리에 별을 단 하얀 고양이', en: 'A white cat with a star on her head' },
    color: '#f39bc0',
    opening: {
      walk: {
        ko: '안녕! 나는 고양이 살랑이야. 공원에 숨은 선물을 다 모으면 우리 만날 수 있다냥! 걸으면서 오늘 있었던 일 들려줄래?',
        en: "Hi! I'm Breezy the cat. Find all the treats hidden in the park, and we'll meet! Tell me about your day as you walk?",
      },
      talk: {
        ko: '안녕! 나는 고양이 살랑이야. 바람이 살랑살랑 기분 좋다냥. 오늘 너는 어떤 하루를 보냈어?',
        en: "Hi! I'm Breezy the cat. The breeze feels so nice today. How was your day?",
      },
    },
  },
  owl: {
    emoji: '🦉',
    name: { ko: '호호', en: 'Hoho' },
    kind: { ko: '부엉이', en: 'owl' },
    about: { ko: '동그란 안경을 쓴 척척박사 부엉이', en: 'A wise owl with round glasses' },
    color: '#b08a6a',
    opening: {
      walk: {
        ko: '안녕! 나는 부엉이 호호야. 공원에 숨은 선물을 다 모으면 우리 만날 수 있어. 걸으면서 오늘 있었던 일 들려줄래?',
        en: "Hi! I'm Hoho the owl. Find all the treats hidden in the park, and we'll meet. Tell me about your day as you walk?",
      },
      talk: {
        ko: '안녕! 나는 부엉이 호호야. 호호, 오늘 공원이 참 예쁘다. 오늘 너한테는 무슨 일이 있었어?',
        en: "Hi! I'm Hoho the owl. The park is so pretty today. So, what happened today?",
      },
    },
  },
};

export const FRIEND_IDS = Object.keys(FRIENDS);

// Things to find in the park (RBBadaProps in the Unreal project).
export const ITEMS = {
  star: { emoji: '⭐', ko: '반짝별', en: 'Star' },
  lollipop: { emoji: '🍭', ko: '막대사탕', en: 'Lollipop' },
  balloon: { emoji: '🎈', ko: '풍선', en: 'Balloon' },
  icecream: { emoji: '🍦', ko: '아이스크림', en: 'Ice cream' },
  gift: { emoji: '🎁', ko: '선물 상자', en: 'Gift' },
  apple: { emoji: '🍎', ko: '빨간 사과', en: 'Apple' },
  poop: { emoji: '💩', ko: '똥 치우기 착한 일', en: 'Cleaned up the poop' },
  golden_poop: { emoji: '✨💩', ko: '황금똥', en: 'Golden poop' },
  toilet: { emoji: '🚽', ko: '화장실 도착', en: 'Made it to the toilet' },
};

// What the friend says during the poop game. {name} is the friend's name.
export const GAME_LINES = {
  urge: {
    ko: '앗! 나 똥 마려워! 저기 화장실까지 같이 뛰어가 줄래?',
    en: 'Uh-oh! I need to poop! Can you run with me to that toilet?',
  },
  urgeNoToilet: {
    ko: '앗! 나 똥 마려워! 화장실이 안 보여, 어떡해!',
    en: "Uh-oh! I need to poop! I can't see a toilet anywhere!",
  },
  toilet: {
    ko: '휴, 시원하다! 같이 와 줘서 고마워!',
    en: 'Phew, that feels better! Thanks for coming with me!',
  },
  ground: {
    ko: '앗, 참지 못했어! 부끄러워라. 같이 치워 줄래?',
    en: "Oops, I couldn't hold it! So embarrassing. Will you help me clean up?",
  },
  golden: {
    ko: '우와! 반짝반짝 황금똥이야! 얼른 치워 보자!',
    en: 'Wow! A shiny golden poop! Quick, let us clean it up!',
  },
  // Collecting: each kind of treat exists 10 times in the park. A 🧹 broom comes with every 3 🎁
  // gift boxes, every full set of 10 of another kind, and every balloon blown up. A broom is needed
  // to clean up a poop, and a cleaned poop gives a balloon that the child blows up with real breath
  // (RBBadaBridge, breathe.js). {item} is the treat's name.
  toolEarned: {
    ko: '{item} 10개를 다 모았다! 🧹 빗자루가 생겼어. 이제 똥을 치울 수 있어!',
    en: 'You found all 10 {item}s! You got a 🧹 broom. Now we can clean up poop!',
  },
  toolFromGifts: {
    ko: '선물 상자를 세 개 모았더니 🧹 빗자루가 나왔어! 이제 똥을 치울 수 있어!',
    en: 'Three gift boxes, and out came a 🧹 broom! Now we can clean up poop!',
  },
  toolFromBalloon: {
    ko: '풍선이 날아가면서 🧹 빗자루를 떨어뜨렸어! 다음 똥도 치울 수 있겠다!',
    en: 'The balloon dropped a 🧹 broom as it flew away! We can clean up the next poop too!',
  },
  needTool: {
    ko: '앗, 똥을 치우려면 🧹 빗자루가 있어야 해! 선물 상자를 세 개 모으면 생겨.',
    en: 'Oops, we need a 🧹 broom to clean that up! Find three gift boxes to get one.',
  },
  // The child can run (🏃 / Shift) and, as an owl, fly (🪽 / Space held).
  canFly: {
    ko: '그거 알아? 너도 부엉이라서 날 수 있어! 🪽 날개 버튼을 꾹 누르면 하늘로 날아올라. 높이서 보면 선물이 잘 보일 거야!',
    en: 'Guess what? You are an owl, so you can fly! Hold the 🪽 wing button to soar up. Treats are easy to spot from up high!',
  },
  canFlyKeys: {
    ko: '그거 알아? 너도 부엉이라서 날 수 있어! 스페이스 키를 꾹 누르고 있으면 하늘로 날아올라. 시프트 키를 누르면 빨리 달려!',
    en: 'Guess what? You are an owl, so you can fly! Hold the space bar to soar up, and hold shift to run fast!',
  },
  stale: {
    ko: '으, 똥 냄새 때문에 기운이 빠져… 🧹 빗자루로 치워 줄래?',
    en: 'Ugh, that poop smell makes me tired… can you clean it up with a 🧹 broom?',
  },
  tired: {
    ko: '나 조금 힘들어서 천천히 걸을게… 똥을 치우면 다시 기운이 날 것 같아.',
    en: "I'm a bit tired, so I'll walk slowly… I'll feel better once the poop is cleaned up.",
  },
  energyBack: {
    ko: '휴, 깨끗해졌다! 다시 기운이 나!',
    en: 'Phew, all clean! I feel strong again!',
  },
  balloonFound: {
    ko: '똥을 치워 줘서 고마워! 선물로 풍선을 줄게. 바람이 쏙 빠져 있네, 후우 불어서 빵빵하게 만들어 줄래?',
    en: 'Thanks for cleaning up! Here is a balloon for you. It is all flat — can you blow it up big?',
  },
  balloonDone: {
    ko: '우와, 빵빵한 풍선이다! 네 숨 정말 힘차다!',
    en: 'Wow, what a big balloon! Your breath is so strong!',
  },
  allDone: {
    ko: '우와! 선물을 전부 다 모았어! 나 저기서 기다리고 있어. 노란 화살표를 따라 나를 만나러 와 줘!',
    en: 'Wow! You found every treat! I am waiting over there. Follow the yellow arrow and come meet me!',
  },
  levelUp: {
    ko: '야호! 똥을 세 번 치워 줘서 내가 한 뼘 자랐어! 이제 레벨 {level}이야!',
    en: 'Yay! You cleaned up three poops, so I grew a little! I am level {level} now!',
  },
  hunt: {
    ko: '공원 곳곳에 선물이 열 개씩 숨어 있어! 다 모으면 우리 만나자. 나는 저 끝에서 기다릴게!',
    en: 'Ten of each treat are hidden all over the park! Find them all and we will meet. I will wait at the end!',
  },
};

// Treats hidden in the park (10 of each) — order of the collection board. Balloons are not hidden:
// one comes with every cleaned poop and is blown up by the child.
export const COLLECT_KINDS = ['star', 'lollipop', 'icecream', 'gift', 'apple'];

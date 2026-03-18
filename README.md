# Tchaikovskussy

Tchaikovskussy is a communication-first multilingual chat app. Each person chooses the language they want to hear, the system infers the language they wrote in, and BabelFish-style translation lets one room work across multiple languages.

This branch is focused on multilingual communication. Tone modification is no longer part of the user product flow. Admin controls remain for provider/model management, language access, user management, and context controls.

## Core Idea

```text
User types naturally
        |
        v
Backend infers the sender's source language
        |
        v
Each recipient gets the message translated into their preferred heard language
        |
        v
People using different languages can converse in one room
```

## Product Direction

- communication-first multilingual chat
- user-facing heard-language preference with inferred source language
- admin-managed allowed languages
- unilateral translation for each recipient
- translation result reuse for recipients sharing the same target language
- admin-controlled model/provider selection remains available

Canonical repo for the new product:
- `mojomast/Tchaikovskussy`

## Quick Start

### Prerequisites

- Python 3.10+
- Node.js 18+
- An API key for model-backed translation

### 1. Backend

```bash
cd backend
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
export LLM_API_KEY="your-key-here"
export ADMIN_PASSWORD="your-password"
python main.py
```

Backend runs at `http://localhost:8000`.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:5173` and proxies API calls to the backend.

### 3. Use It

1. Open `http://localhost:5173`
2. Join with a username
3. Open **Settings**
4. Choose `I hear`
5. Enable BabelFish translation
6. Press `Save Settings`
6. Start chatting in your own language

## Help In The App

The UI includes a built-in `Help` panel that explains:
- how `I hear` works
- what `heard as` and `spoken in` mean on messages
- when to turn BabelFish translation on
- how to compare translated output with originals

### 4. Admin Setup

1. Open **Admin**
2. Enter the admin password
3. Configure:
   - model/provider
   - allowed languages

## BabelFish Preferences

Each user has these key settings:

- `perceiving_language` — the language they want to read in
- `translation_enabled` — whether incoming chat should be mediated into their hearing language

Internally, the backend still tracks `speaking_language` for compatibility, but the user-facing UI now relies on inferred source language instead of asking users to manage both sides manually.

This creates a unilateral translation model:
- one sender writes once
- each recipient receives a version translated for them

If multiple recipients share the same target language, the backend reuses one translation result for that message/language pair instead of making duplicate model requests.

## Admin Controls

The admin panel keeps the controls that matter for a communication tool:

- provider selection
- model selection
- API key management
- advanced model parameters
- allowed languages for users
- user management
- context/reset controls

## API Highlights

### Auth

```text
POST /auth/join
GET  /auth/session
POST /auth/admin
```

### User Preferences

```text
GET  /preferences
POST /preferences
```

Example update payload:

```json
{
  "translation_enabled": true,
  "perceiving_language": "Spanish",
  "target_language": "Spanish"
}
```

### Admin Personalization

```text
GET  /admin/personalization
POST /admin/personalization
```

Example admin payload:

```json
{
  "available_languages": ["English", "Spanish", "German", "Japanese"]
}
```

## Development Status

Implemented on this branch:
- heard-language-only BabelFish settings flow
- inferred source-language labels for senders
- admin-controlled language availability
- admin-controlled provider/model configuration
- personalized recipient-side translation flow
- explicit Save/Reset draft flow for user settings
- explicit Apply/Reset draft flow for admin language access changes
- live message deduplication across websocket/history refreshes
- per-message translation caching for recipients sharing a target language
- updated UI copy toward communication-first chat
- built-in help panel for users

Still to do for the full fork:
- rename repo/package/service identifiers away from ToneChat
- continue trimming remaining backend compatibility fields tied to the old product history

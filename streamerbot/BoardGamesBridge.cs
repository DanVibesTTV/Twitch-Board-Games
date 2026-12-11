// Twitch Board Games — Streamer.bot bridge action
// ------------------------------------------------
// Paste this whole file into an "Execute C# Code" sub-action of an action named
//   BoardGames · Bridge
// (no trigger needed — the overlay runs it over the WebSocket server).
//
// The overlay passes an `op` argument plus op-specific arguments:
//   op = chat              message
//   op = whisper           user, message
//   op = predictionCreate  title, outcomes ("a|b|c", 2–10), seconds
//   op = predictionLock
//   op = predictionCancel
//   op = alert             alertKey, alertTitle, alertText, alertVars ("game|gameName|…"), plus one
//                          argument per variable. Keys this file doesn't list yet fire "Other Game Event".
//
// Alerts fire Streamer.bot custom triggers ("Stream Board Games" in the trigger menu:
// Custom → Stream Board Games). Turn on "Precompile on application start" for this
// sub-action so the triggers are registered when Streamer.bot starts.
// Resolving is done by the second action, "BoardGames · Resolve", using the
// built-in "Resolve Last Prediction" sub-action (see docs/STREAMERBOT.md).

using System;
using System.Collections.Generic;
// No System.Linq on purpose: Streamer.bot doesn't reference System.Core by default.

public class CPHInline
{
    // One custom trigger per alert: title, key, categories ("|"-separated).
    // Keep in sync with core/alert-list.js (a test checks it).
    private static readonly string[,] TRIGGERS = {
        { "Game Lobby Opened", "lobby_opened", "Stream Board Games" },
        { "Player Joined", "player_joined", "Stream Board Games" },
        { "Game Started", "game_started", "Stream Board Games" },
        { "Game Ended", "game_ended", "Stream Board Games" },
        { "Game Stopped", "game_stopped", "Stream Board Games" },
        { "Other Game Event", "game_event", "Stream Board Games" },
        { "Question Started", "trivia_question", "Stream Board Games|Trivia Champ" },
        { "Question Answered", "trivia_answered", "Stream Board Games|Trivia Champ" },
        { "Correct Answer", "trivia_correct", "Stream Board Games|Trivia Champ" },
        { "Wrong Answer", "trivia_wrong", "Stream Board Games|Trivia Champ" },
        { "Wedge Won", "trivia_wedge", "Stream Board Games|Trivia Champ" },
        { "All In", "holdem_all_in", "Stream Board Games|Texas Hold 'em" },
        { "Hand Won", "holdem_hand_won", "Stream Board Games|Texas Hold 'em" },
        { "Player Out", "holdem_player_out", "Stream Board Games|Texas Hold 'em" },
        { "Blackjack!", "blackjack_blackjack", "Stream Board Games|Neon Blackjack" },
        { "Big Win", "blackjack_big_win", "Stream Board Games|Neon Blackjack" },
        { "Dealer Busts", "blackjack_dealer_bust", "Stream Board Games|Neon Blackjack" },
        { "Player Out", "blackjack_player_out", "Stream Board Games|Neon Blackjack" },
        { "Capture", "chess_capture", "Stream Board Games|Neon Chess" },
        { "Check", "chess_check", "Stream Board Games|Neon Chess" },
        { "Promotion", "chess_promotion", "Stream Board Games|Neon Chess" },
        { "Round Started (prompt card)", "shit_round_started", "Stream Board Games|S.H.I.T." },
        { "Answer Revealed", "shit_answer", "Stream Board Games|S.H.I.T." },
        { "Round Won", "shit_round_won", "Stream Board Games|S.H.I.T." },
        { "Grid Started", "glyph_grid_started", "Stream Board Games|Glyph Hunt" },
        { "Word Found", "glyph_word_found", "Stream Board Games|Glyph Hunt" },
        { "Grid Done", "glyph_grid_done", "Stream Board Games|Glyph Hunt" },
        { "Word Started", "hexagram_word_started", "Stream Board Games|Hexagram" },
        { "Word Done", "hexagram_word_done", "Stream Board Games|Hexagram" },
        { "Hostile Takeover", "megacity_takeover", "Stream Board Games|Megacity Tycoon" },
        { "Bankruptcy", "megacity_bankrupt", "Stream Board Games|Megacity Tycoon" },
        { "Backer Wheel", "megacity_wheel", "Stream Board Games|Megacity Tycoon" },
        { "City Council Event", "megacity_council", "Stream Board Games|Megacity Tycoon" },
        { "Jackpot or Bust", "megacity_jackpot", "Stream Board Games|Megacity Tycoon" },
        { "Trade Accepted", "megacity_trade", "Stream Board Games|Megacity Tycoon" },
        { "Stake Bought", "megacity_stake", "Stream Board Games|Megacity Tycoon" },
    };

    public void Init()
    {
        for (int i = 0; i < TRIGGERS.GetLength(0); i++)
            Register(TRIGGERS[i, 0], TRIGGERS[i, 1], TRIGGERS[i, 2].Split('|'));
    }

    private void Register(string title, string key, string[] categories)
    {
        CPH.RegisterCustomTrigger(title, "boardgames_" + key, categories);
    }

    private static bool Known(string key)
    {
        for (int i = 0; i < TRIGGERS.GetLength(0); i++)
            if (TRIGGERS[i, 1] == key) return true;
        return false;
    }

    public bool Execute()
    {
        string op = Arg("op");
        switch (op)
        {
            case "chat":
                CPH.SendMessage(Arg("message"), true);
                break;

            case "whisper":
                CPH.SendWhisper(Arg("user"), Arg("message"), true);
                break;

            case "predictionCreate":
            {
                List<string> outcomes = new List<string>();
                foreach (string part in Arg("outcomes").Split('|'))
                {
                    string title = part.Trim();
                    if (title.Length > 0 && outcomes.Count < 10) outcomes.Add(title);
                }
                if (outcomes.Count < 2)
                {
                    CPH.LogWarn("[BoardGames] prediction needs at least 2 outcomes");
                    return false;
                }
                int seconds;
                if (!int.TryParse(Arg("seconds"), out seconds)) seconds = 60;
                seconds = Math.Max(30, Math.Min(1800, seconds));
                string id = CPH.TwitchPredictionCreate(Arg("title"), outcomes, seconds);
                CPH.SetGlobalVar("boardGamesPredictionId", id ?? "", false);
                break;
            }

            case "predictionLock":
                if (PredictionId() != "") CPH.TwitchPredictionLock(PredictionId());
                break;

            case "predictionCancel":
                if (PredictionId() != "") CPH.TwitchPredictionCancel(PredictionId());
                CPH.SetGlobalVar("boardGamesPredictionId", "", false);
                break;

            case "alert":
            {
                // Only the alert's own variables travel on, under their own names.
                Dictionary<string, object> vars = new Dictionary<string, object>();
                foreach (string name in Arg("alertVars").Split('|'))
                {
                    if (name.Length > 0) vars[name] = Arg(name);
                }
                string key = Arg("alertKey");
                if (!Known(key))
                {
                    // An alert from a newer overlay than this import: fire the catch-all trigger.
                    vars["event"] = key;
                    vars["eventTitle"] = Arg("alertTitle").Length > 0 ? Arg("alertTitle") : key;
                    vars["eventText"] = Arg("alertText");
                    key = "game_event";
                }
                CPH.TriggerCodeEvent("boardgames_" + key, vars);
                break;
            }

            default:
                CPH.LogWarn("[BoardGames] unknown op '" + op + "'");
                return false;
        }
        return true;
    }

    // Arguments from the WebSocket can arrive as strings or numbers — read everything as text.
    private string Arg(string key)
    {
        object value;
        return CPH.TryGetArg(key, out value) && value != null ? value.ToString() : "";
    }

    private string PredictionId()
    {
        return CPH.GetGlobalVar<string>("boardGamesPredictionId", false) ?? "";
    }
}

const express = require('express');
const { createClient } = require('@supabase/supabase-js');
const app = express();

app.use(express.json());

// --- CONFIGURATION ---
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

// Add a check to ensure variables exist
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    console.error("CRITICAL ERROR: Supabase variables are missing in Railway!");
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// --- 1. REGISTRATION ENDPOINT ---
app.post('/register', async (req, res) => {
    try {
        const { telegram_id, username, full_name } = req.body;
        console.log("Received registration request for Telegram ID:", telegram_id);

        // Check if user exists
        const { data: existingUser, error: fetchError } = await supabase
            .from('users')
            .select('*')
            .eq('telegram_id', telegram_id)
            .maybeSingle();

        if (fetchError) {
            console.error("Fetch Error:", fetchError);
            return res.status(500).json({ error: fetchError.message });
        }

        if (existingUser) {
            console.log("User already exists.");
            return res.json({ status: "success", message: "User already exists", user: existingUser });
        }

        // Generate Universal ONKVA ID
        const onkva_id = 'ONK-' + telegram_id.toString().slice(-6);
        const referral_code = 'REF-' + Math.random().toString(36).substring(2, 8).toUpperCase();

        console.log("Creating new user:", onkva_id);

        const { data: newUser, error: insertError } = await supabase
            .from('users')
            .insert([{ 
                onkva_id: onkva_id, 
                telegram_id: Number(telegram_id), // Force this to be a Number for BIGINT
                username: username || '', 
                full_name: full_name || '', 
                referral_code: referral_code,
                points_balance: 0 
            }])
            .select()
            .single();

        if (insertError) {
            console.error("Insert Error:", insertError);
            return res.status(500).json({ error: insertError.message, details: insertError.details });
        }
        
        console.log("User successfully created!");
        res.json({ status: "success", message: "User registered", user: newUser });

    } catch (err) {
        console.error("Critical Server Error:", err);
        res.status(500).json({ error: err.message });
    }
});

// --- 2. BALANCE ENDPOINT ---
app.get('/balance/:telegram_id', async (req, res) => {
    try {
        const { telegram_id } = req.params;
        
        const { data: user, error } = await supabase
            .from('users')
            .select('points_balance, is_vip, onkva_id')
            .eq('telegram_id', telegram_id)
            .maybeSingle();

        if (error) {
            console.error("Balance Fetch Error:", error);
            return res.status(500).json({ error: error.message });
        }
        if (!user) return res.status(404).json({ error: "User not found" });
        
        res.json({ status: "success", balance: user.points_balance, is_vip: user.is_vip, onkva_id: user.onkva_id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// --- SERVER START ---
const PORT = process.env.PORT || 8080;
app.listen(PORT, () => {
    console.log(`ONKVA Central Brain running on port ${PORT}`);
});

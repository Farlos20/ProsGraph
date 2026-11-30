from flask import Blueprint, jsonify, render_template
from flask import Flask
from routes import main

app = Flask(__name__)

app.register_blueprint(main)

app = Blueprint("main", __name__)


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/health")
def health():
    return jsonify(status="ok", app="PhôsGraphe")

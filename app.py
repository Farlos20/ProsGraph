from app import create_app
from flask import Flask
from routes import main

app = Flask(__name__)

app.register_blueprint(main)

app = create_app()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)

